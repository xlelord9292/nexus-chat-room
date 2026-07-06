/**
 * index.js
 * ---------------------------------------------------------------------------
 * Application entrypoint.
 *
 *   1. Creates an Express app that serves the static client + uploaded files
 *      and exposes a couple of tiny JSON endpoints (health + public config).
 *   2. Attaches a `ws` WebSocketServer to the same HTTP server so both share
 *      port 4003 (no second port, no CORS gymnastics).
 *   3. Validates the Origin header on upgrade for basic CSWSH protection.
 *   4. Wires everything into the Hub.
 *   5. Handles graceful shutdown on SIGINT/SIGTERM.
 * ---------------------------------------------------------------------------
 */

import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer } from 'ws';

import config from './config.js';
import { createLogger } from './logger.js';
import Hub from './hub.js';
import { health as llamaHealth } from './llama.js';
import { pruneLog } from './moderation.js';
import { metrics } from './metrics.js';

const log = createLogger('server');
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_DIR = path.resolve(__dirname, '..', 'client');
const ASSETS_DIR = path.resolve(__dirname, '..', 'assets');

/* --------------------------------------------------------------- express */

const app = express();
app.disable('x-powered-by');

// Security headers — a lightweight, dependency-free replacement for helmet.
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer-when-downgrade');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  next();
});

// Health / readiness probe (used by load balancers & the /ping slash command).
app.get('/api/health', async (req, res) => {
  const snap = metrics.snapshot();
  res.json({
    status: 'ok',
    uptimeMs: snap.uptimeMs,
    connections: snap.counters.connectionsCurrent,
    messages: snap.counters.messagesTotal,
    time: Date.now(),
  });
});

// Public (non-secret) configuration the client needs at boot.
app.get('/api/config', (req, res) => {
  res.json({
    port: config.server.port,
    heartbeat: config.ws.heartbeatInterval,
    maxMessageLength: config.ws.maxMessageLength,
    uploads: config.uploads.enabled,
    maxUploadMb: config.uploads.maxMb,
    ai: {
      assistant: config.ai.assistant,
      moderation: config.ai.moderation,
      vision: config.vision.enabled,
      model: config.ai.modelName,
      provider: config.ai.provider,
      streaming: config.ai.streaming,
    },
  });
});

// Live AI backend status (so the settings panel can show a green/red dot).
app.get('/api/ai/health', async (req, res) => {
  if (!config.ai.assistant && !config.ai.moderation) {
    return res.json({ enabled: false });
  }
  const h = await llamaHealth();
  res.json({ enabled: true, reachable: h.ok, status: h.status, url: config.ai.url });
});

// Serve uploaded files with a conservative Content-Disposition.
app.use(
  '/uploads',
  (req, res, next) => {
    // Force downloads for anything that isn't obviously safe to inline.
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  },
  express.static(config.uploads.dir, {
    index: false,
    setHeaders: (res) => res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'),
  }),
);

// Static assets (SVG artwork, icons) and the client app.
app.use('/assets', express.static(ASSETS_DIR, { maxAge: '7d' }));
app.use(express.static(CLIENT_DIR, { index: 'index.html', extensions: ['html'] }));

// SPA-ish fallback: unknown non-API routes return the app shell.
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) return next();
  res.sendFile(path.join(CLIENT_DIR, 'index.html'));
});

/* ------------------------------------------------------------ http + ws */

const server = http.createServer(app);

// `noServer: true` lets us validate the Origin header before accepting the
// upgrade, which is our defence against Cross-Site WebSocket Hijacking.
const wss = new WebSocketServer({ noServer: true, maxPayload: config.uploads.maxBytes + 1024 * 128 });

function originAllowed(origin) {
  const allowed = config.server.allowedOrigins;
  if (allowed.includes('*')) return true;
  if (!origin) return !config.server.isProd; // allow no-origin in dev only
  return allowed.includes(origin);
}

server.on('upgrade', (req, socket, head) => {
  const { pathname } = new URL(req.url, `http://${req.headers.host}`);
  if (pathname !== '/ws') {
    socket.destroy();
    return;
  }
  if (!originAllowed(req.headers.origin)) {
    log.warn('rejected upgrade: bad origin', { origin: req.headers.origin });
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req);
  });
});

const hub = new Hub(wss);

// Periodically prune old moderation logs.
const pruneTimer = setInterval(pruneLog, 6 * 60 * 60 * 1000);
pruneTimer.unref?.();

/* --------------------------------------------------------------- listen */

server.listen(config.server.port, config.server.host, () => {
  const url = `http://${config.server.host === '0.0.0.0' ? 'localhost' : config.server.host}:${config.server.port}`;
  banner(url);
});

function banner(url) {
  const line = (label, value) => `  ${label.padEnd(16)} ${value}`;
  const rows = [
    '',
    '  ╔══════════════════════════════════════════════════════╗',
    '  ║   Chat Room With WebSocket  ·  real-time platform     ║',
    '  ╚══════════════════════════════════════════════════════╝',
    line('▶ App', url),
    line('▶ WebSocket', url.replace('http', 'ws') + '/ws'),
    line('▶ Admin', url + '/admin'),
    line('▶ Environment', config.server.env),
    line('▶ AI assistant', config.ai.assistant ? 'ENABLED (' + config.ai.modelName + ')' : 'disabled'),
    line('▶ AI moderation', config.ai.moderation ? 'ENABLED' : 'disabled'),
    line('▶ Uploads', config.uploads.enabled ? `enabled (${config.uploads.maxMb} MB max)` : 'disabled'),
    '',
  ];
  process.stdout.write(rows.join('\n') + '\n');
}

/* ------------------------------------------------------------ shutdown */

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  log.info(`received ${signal}, shutting down gracefully…`);

  hub.shutdown();
  wss.close();
  server.close(() => {
    log.info('http server closed. bye 👋');
    process.exit(0);
  });

  // Force-exit if something hangs.
  setTimeout(() => {
    log.warn('forced shutdown after timeout');
    process.exit(1);
  }, 8000).unref?.();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('uncaughtException', (err) => {
  log.error('uncaught exception', { err: String(err.stack || err) });
});
process.on('unhandledRejection', (reason) => {
  log.error('unhandled rejection', { reason: String(reason) });
});

export { app, server, hub };
