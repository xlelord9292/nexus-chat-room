/**
 * uploads.js
 * ---------------------------------------------------------------------------
 * Client-side chunked uploader. Reads a File, slices it into base64 chunks,
 * and streams them over the WebSocket so the server can report live progress.
 *
 * We resolve a Promise with the committed file descriptor once the server
 * confirms the upload (UPLOAD_DONE), or reject on UPLOAD_ERROR.
 * ---------------------------------------------------------------------------
 */

import { MSG } from './protocol.js';

const CHUNK_SIZE = 48 * 1024; // 48 KB raw -> ~64 KB base64 per frame

/** Convert an ArrayBuffer slice to base64 without blowing the call stack. */
function toBase64(bytes) {
  let binary = '';
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

/**
 * Upload a File over the given WSClient.
 * @param {WSClient} ws
 * @param {File} file
 * @param {(progress:number)=>void} onProgress  0..1
 * @returns {Promise<object>} committed descriptor { url, name, mime, size, kind }
 */
export function uploadFile(ws, file, onProgress) {
  return new Promise((resolve, reject) => {
    // A short-lived correlation via the returned uploadId from UPLOAD_PROGRESS.
    let uploadId = null;
    let offset = 0;
    const reader = new FileReader();

    const offProgress = ws.on(MSG.UPLOAD_PROGRESS, (d) => {
      if (uploadId === null && typeof d.id === 'string') {
        uploadId = d.id;
        sendNextChunk();
        return;
      }
      if (d.id === uploadId) {
        onProgress?.(d.progress);
        if (offset < file.size) sendNextChunk();
        else finish();
      }
    });

    const offDone = ws.on(MSG.UPLOAD_DONE, (d) => {
      if (d.id === uploadId) {
        cleanup();
        resolve(d.file);
      }
    });

    const offError = ws.on(MSG.UPLOAD_ERROR, (d) => {
      if (!uploadId || d.id === uploadId || d.id === undefined) {
        cleanup();
        reject(new Error(d.message || 'Upload failed'));
      }
    });

    function cleanup() {
      offProgress();
      offDone();
      offError();
    }

    function sendNextChunk() {
      const slice = file.slice(offset, offset + CHUNK_SIZE);
      offset += CHUNK_SIZE;
      reader.onload = () => {
        const bytes = new Uint8Array(reader.result);
        ws.send(MSG.UPLOAD_CHUNK, { id: uploadId, data: toBase64(bytes) });
      };
      reader.onerror = () => {
        cleanup();
        reject(new Error('Failed to read file'));
      };
      reader.readAsArrayBuffer(slice);
    }

    function finish() {
      ws.send(MSG.UPLOAD_DONE, { id: uploadId });
    }

    // Kick off the handshake.
    ws.send(MSG.UPLOAD_START, { name: file.name, mime: file.type || 'application/octet-stream', size: file.size });
  });
}
