/**
 * logger.js
 * ---------------------------------------------------------------------------
 * A tiny, dependency-free structured logger with ANSI colours, log levels,
 * and an in-memory ring buffer so the admin dashboard can stream recent logs
 * to moderators without touching the disk.
 * ---------------------------------------------------------------------------
 */

import config from './config.js';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const MIN_LEVEL = config.server.isProd ? LEVELS.info : LEVELS.debug;

// ANSI colour codes — disabled automatically when output isn't a TTY.
const useColour = process.stdout.isTTY;
const c = (code, text) => (useColour ? `\x1b[${code}m${text}\x1b[0m` : text);

const PALETTE = {
  debug: (t) => c('90', t), // grey
  info: (t) => c('36', t), // cyan
  warn: (t) => c('33', t), // yellow
  error: (t) => c('31', t), // red
  dim: (t) => c('2', t),
  bold: (t) => c('1', t),
};

// Ring buffer of the most recent log lines (for the admin panel).
const RING_SIZE = 500;
const ring = [];
const subscribers = new Set();

function pushRing(entry) {
  ring.push(entry);
  if (ring.length > RING_SIZE) ring.shift();
  for (const fn of subscribers) {
    try {
      fn(entry);
    } catch {
      /* never let a bad subscriber crash logging */
    }
  }
}

function log(level, scope, message, meta) {
  if (LEVELS[level] < MIN_LEVEL) return;

  const ts = new Date();
  const entry = {
    level,
    scope,
    message,
    meta: meta ?? null,
    time: ts.toISOString(),
  };
  pushRing(entry);

  const time = PALETTE.dim(ts.toLocaleTimeString('en-GB'));
  const tag = PALETTE[level](`[${level.toUpperCase()}]`.padEnd(7));
  const scopeStr = PALETTE.bold(`(${scope})`);
  const metaStr =
    meta && Object.keys(meta).length ? PALETTE.dim(' ' + JSON.stringify(meta)) : '';

  const line = `${time} ${tag} ${scopeStr} ${message}${metaStr}`;
  if (level === 'error') process.stderr.write(line + '\n');
  else process.stdout.write(line + '\n');
}

/**
 * Create a scoped logger so each module tags its output, e.g.
 *   const log = createLogger('ws');
 *   log.info('client connected', { id });
 */
export function createLogger(scope) {
  return {
    debug: (msg, meta) => log('debug', scope, msg, meta),
    info: (msg, meta) => log('info', scope, msg, meta),
    warn: (msg, meta) => log('warn', scope, msg, meta),
    error: (msg, meta) => log('error', scope, msg, meta),
  };
}

/** Return a snapshot of the recent log ring buffer. */
export function recentLogs() {
  return ring.slice();
}

/** Subscribe to live log entries (used by the admin dashboard). */
export function subscribeLogs(fn) {
  subscribers.add(fn);
  return () => subscribers.delete(fn);
}

export default createLogger;
