/**
 * config.js
 * ---------------------------------------------------------------------------
 * Centralised, strongly-typed application configuration.
 *
 * We read from `process.env` exactly once here and expose a frozen object so
 * the rest of the codebase never touches `process.env` directly. This keeps
 * configuration predictable, testable, and documented in a single place.
 *
 * A tiny zero-dependency `.env` loader is included so users don't need the
 * `dotenv` package. Node 20.6+ also supports `--env-file`, but we parse it
 * ourselves for maximum compatibility (Node 18+).
 * ---------------------------------------------------------------------------
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

/**
 * Minimal `.env` parser — supports `KEY=value`, comments (`#`), quoted values,
 * and blank lines. Existing `process.env` values always win (CI / shell wins).
 */
function loadDotEnv(file) {
  try {
    const raw = fs.readFileSync(file, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      // Strip surrounding quotes if present.
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (!(key in process.env)) process.env[key] = value;
    }
  } catch {
    /* No .env file — that's fine, defaults apply. */
  }
}

loadDotEnv(path.join(ROOT, '.env'));

/* ------------------------------------------------------------------ helpers */

const str = (key, fallback = '') =>
  process.env[key] !== undefined && process.env[key] !== ''
    ? process.env[key]
    : fallback;

const num = (key, fallback) => {
  const v = Number(process.env[key]);
  return Number.isFinite(v) ? v : fallback;
};

const bool = (key, fallback = false) => {
  const v = str(key, String(fallback)).toLowerCase();
  return v === 'true' || v === '1' || v === 'yes' || v === 'on';
};

const list = (key, fallback = []) => {
  const v = str(key, '');
  if (!v) return fallback;
  return v
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
};

/* ------------------------------------------------------------------- config */

const config = Object.freeze({
  root: ROOT,

  server: Object.freeze({
    port: num('PORT', 4003),
    host: str('HOST', '0.0.0.0'),
    env: str('NODE_ENV', 'development'),
    isProd: str('NODE_ENV', 'development') === 'production',
    allowedOrigins: list('ALLOWED_ORIGINS', ['*']),
  }),

  ws: Object.freeze({
    heartbeatInterval: num('HEARTBEAT_INTERVAL', 30000),
    maxConnectionsPerIp: num('MAX_CONNECTIONS_PER_IP', 20),
    maxConnections: num('MAX_CONNECTIONS', 5000),
    maxMessageLength: num('MAX_MESSAGE_LENGTH', 4000),
  }),

  rateLimit: Object.freeze({
    messages: num('RATE_LIMIT_MESSAGES', 15),
    windowMs: num('RATE_LIMIT_WINDOW', 10000),
  }),

  uploads: Object.freeze({
    enabled: bool('UPLOADS_ENABLED', true),
    maxBytes: num('MAX_UPLOAD_MB', 25) * 1024 * 1024,
    maxMb: num('MAX_UPLOAD_MB', 25),
    dir: path.resolve(ROOT, str('UPLOAD_DIR', 'uploads')),
  }),

  ai: Object.freeze({
    assistant: bool('AI_ASSISTANT', false),
    moderation: bool('AI_MODERATION', false),
    url: str('LLAMA_CPP_URL', 'http://127.0.0.1:8080').replace(/\/+$/, ''),
    apiKey: str('LLAMA_CPP_API_KEY', ''),
    modelName: str('MODEL_NAME', 'gpt-oss-20b'),
    provider: str('MODEL_PROVIDER', 'llamacpp'),
    modelPath: str('MODEL_PATH', ''),
    temperature: num('AI_TEMPERATURE', 0.7),
    topP: num('AI_TOP_P', 0.95),
    topK: num('AI_TOP_K', 40),
    maxTokens: num('AI_MAX_TOKENS', 1024),
    contextLength: num('AI_CONTEXT_LENGTH', 8192),
    streaming: bool('AI_STREAMING', true),
    timeout: num('TIMEOUT', 15000),
  }),

  vision: Object.freeze({
    url: str('VISION_MODEL_URL', '').replace(/\/+$/, ''),
    modelName: str('VISION_MODEL_NAME', ''),
    get enabled() {
      return Boolean(str('VISION_MODEL_URL', ''));
    },
  }),

  moderation: Object.freeze({
    threshold: num('MODERATION_THRESHOLD', 0.6),
    failureMode: str('MODERATION_FAILURE_MODE', 'allow'), // "allow" | "block"
    logRetentionDays: num('MODERATION_LOG_RETENTION_DAYS', 30),
  }),

  admin: Object.freeze({
    token: str('ADMIN_TOKEN', 'change-me-please'),
  }),
});

export default config;
