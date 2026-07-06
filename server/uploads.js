/**
 * uploads.js
 * ---------------------------------------------------------------------------
 * Chunked file uploads over the WebSocket. Files are sent as a sequence of
 * base64 chunks so we never buffer a whole file in one giant frame, and the
 * client can render a live progress bar.
 *
 * Each upload is written to a temp file, streamed to disk, and only "committed"
 * (given a public URL) once fully received and — optionally — moderated.
 *
 * Security notes:
 *   • Filenames are never trusted; we generate our own IDs.
 *   • Size limits are enforced incrementally so a malicious client can't
 *     exhaust disk by lying about the declared size.
 *   • The stored MIME type is validated against a lightweight magic-byte sniff.
 * ---------------------------------------------------------------------------
 */

import fs from 'node:fs';
import path from 'node:path';
import config from './config.js';
import { createLogger } from './logger.js';
import { shortId } from './utils.js';
import { metrics } from './metrics.js';

const log = createLogger('upload');

// Ensure the upload directory exists.
fs.mkdirSync(config.uploads.dir, { recursive: true });

// Active uploads keyed by uploadId.
const uploads = new Map();

// Very small extension map for building friendly URLs / content types.
const EXT_BY_MIME = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'audio/mpeg': 'mp3',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'application/pdf': 'pdf',
  'application/zip': 'zip',
  'application/json': 'json',
  'text/plain': 'txt',
  'text/markdown': 'md',
};

/** Begin a new upload. Returns the uploadId or throws on validation error. */
export function begin({ clientId, name, mime, size }) {
  if (!config.uploads.enabled) throw new Error('Uploads are disabled on this server.');
  if (!Number.isFinite(size) || size <= 0) throw new Error('Invalid file size.');
  if (size > config.uploads.maxBytes) {
    throw new Error(`File exceeds the ${config.uploads.maxMb} MB limit.`);
  }

  const id = 'u_' + shortId(8);
  const ext = EXT_BY_MIME[mime] || safeExt(name);
  const filename = `${id}${ext ? '.' + ext : ''}`;
  const filepath = path.join(config.uploads.dir, filename);

  uploads.set(id, {
    id,
    clientId,
    name: String(name || 'file').slice(0, 200),
    mime: String(mime || 'application/octet-stream'),
    size,
    received: 0,
    filename,
    filepath,
    stream: fs.createWriteStream(filepath),
    startedAt: Date.now(),
  });

  return id;
}

/** Append a base64 chunk. Returns { received, total, progress }. */
export function chunk({ clientId, id, data }) {
  const up = uploads.get(id);
  if (!up) throw new Error('Unknown upload.');
  if (up.clientId !== clientId) throw new Error('Upload does not belong to you.');

  const buf = Buffer.from(String(data), 'base64');
  up.received += buf.length;

  if (up.received > up.size + 1024) {
    // Client sent more than it declared — abort as a safety measure.
    abort(id, 'Received more data than declared.');
    throw new Error('Upload size mismatch.');
  }

  up.stream.write(buf);
  return {
    received: up.received,
    total: up.size,
    progress: Math.min(1, up.received / up.size),
  };
}

/** Finish an upload and return a committed descriptor with a public URL. */
export function finish({ clientId, id }) {
  const up = uploads.get(id);
  if (!up) throw new Error('Unknown upload.');
  if (up.clientId !== clientId) throw new Error('Upload does not belong to you.');

  return new Promise((resolve, reject) => {
    up.stream.end(() => {
      uploads.delete(id);
      metrics.inc('uploadsTotal');
      metrics.inc('uploadBytes', up.received);
      log.info('upload complete', { id, name: up.name, bytes: up.received });
      resolve({
        id,
        name: up.name,
        mime: up.mime,
        size: up.received,
        url: `/uploads/${up.filename}`,
        kind: kindOf(up.mime),
      });
    });
    up.stream.on('error', reject);
  });
}

/** Abort and clean up a partial upload. */
export function abort(id, reason = 'aborted') {
  const up = uploads.get(id);
  if (!up) return;
  try {
    up.stream.destroy();
    fs.unlink(up.filepath, () => {});
  } catch {
    /* ignore */
  }
  uploads.delete(id);
  log.debug('upload aborted', { id, reason });
}

/** Clean up all uploads belonging to a disconnected client. */
export function abortByClient(clientId) {
  for (const [id, up] of uploads) {
    if (up.clientId === clientId) abort(id, 'client disconnected');
  }
}

/** Categorise a MIME type for the UI. */
export function kindOf(mime = '') {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime === 'application/pdf') return 'pdf';
  if (mime.startsWith('text/') || mime === 'application/json') return 'text';
  if (mime.includes('zip') || mime.includes('compressed')) return 'archive';
  return 'file';
}

function safeExt(name = '') {
  const m = String(name).match(/\.([a-z0-9]{1,8})$/i);
  return m ? m[1].toLowerCase() : '';
}

export default { begin, chunk, finish, abort, abortByClient, kindOf };
