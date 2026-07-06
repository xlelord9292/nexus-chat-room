/**
 * render.js
 * ---------------------------------------------------------------------------
 * Pure functions that turn data into DOM/HTML fragments. Kept separate so both
 * the global chat and the 1:1 rooms can reuse identical attachment rendering.
 * ---------------------------------------------------------------------------
 */

import { escapeHtml } from './ui.js';

const FILE_ICONS = {
  pdf: '📄',
  archive: '🗜️',
  text: '📝',
  audio: '🎵',
  video: '🎬',
  image: '🖼️',
  file: '📎',
};

function humanBytes(bytes = 0) {
  const u = ['B', 'KB', 'MB', 'GB'];
  let n = bytes;
  let i = 0;
  while (n >= 1024 && i < u.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toFixed(i ? 1 : 0)} ${u[i]}`;
}

/**
 * Build the HTML string for an attachment descriptor:
 *   { url, name, mime, size, kind }
 * Images/video/audio get inline players; everything else gets a file card.
 */
export function attachmentHtml(file) {
  if (!file) return '';
  const name = escapeHtml(file.name || 'file');
  const size = humanBytes(file.size);

  switch (file.kind) {
    case 'image':
      return `<div class="attach">
        <img class="attach__img" src="${file.url}" alt="${name}"
             loading="lazy" data-lightbox="${file.url}" data-name="${name}" />
      </div>`;
    case 'video':
      return `<div class="attach">
        <video controls preload="metadata" src="${file.url}"></video>
      </div>`;
    case 'audio':
      return `<div class="attach">
        <audio controls preload="none" src="${file.url}"></audio>
      </div>`;
    default:
      return `<div class="attach">
        <a class="attach__file" href="${file.url}" download="${name}" target="_blank" rel="noopener">
          <span class="attach__icon">${FILE_ICONS[file.kind] || '📎'}</span>
          <span class="attach__meta">
            <span class="attach__name">${name}</span>
            <span class="attach__size">${size} · ${escapeHtml(file.mime || '')}</span>
          </span>
        </a>
      </div>`;
  }
}

/** A small serialised-reactions -> HTML helper. */
export function reactionsHtml(reactions = {}) {
  const entries = Object.entries(reactions);
  if (!entries.length) return '';
  return `<div class="reactions">${entries
    .map(([emoji, count]) => `<button class="reaction" data-emoji="${escapeHtml(emoji)}">${emoji} <span>${count}</span></button>`)
    .join('')}</div>`;
}

export { humanBytes };
