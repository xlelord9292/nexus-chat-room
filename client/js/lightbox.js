/**
 * lightbox.js
 * ---------------------------------------------------------------------------
 * A fullscreen image viewer with zoom, pan, keyboard shortcuts, download, and
 * "open original". Uses transforms (GPU-accelerated) for smooth interaction.
 * ---------------------------------------------------------------------------
 */

import { $ } from './ui.js';

let scale = 1;
let tx = 0;
let ty = 0;
let dragging = false;
let startX = 0;
let startY = 0;

const els = {};

function apply() {
  els.img.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
}

function reset() {
  scale = 1;
  tx = 0;
  ty = 0;
  apply();
}

export function initLightbox() {
  els.box = $('#lightbox');
  els.stage = $('#lightbox-stage');
  els.img = $('#lightbox-img');
  els.caption = $('#lightbox-caption');
  els.download = $('#lb-download');
  els.open = $('#lb-open');

  $('#lb-close').addEventListener('click', close);
  $('#lb-zoom-in').addEventListener('click', () => zoom(1.25));
  $('#lb-zoom-out').addEventListener('click', () => zoom(0.8));

  // Wheel to zoom.
  els.stage.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      zoom(e.deltaY < 0 ? 1.12 : 0.9);
    },
    { passive: false },
  );

  // Drag to pan.
  els.stage.addEventListener('pointerdown', (e) => {
    dragging = true;
    startX = e.clientX - tx;
    startY = e.clientY - ty;
    els.stage.setPointerCapture(e.pointerId);
  });
  els.stage.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    tx = e.clientX - startX;
    ty = e.clientY - startY;
    apply();
  });
  els.stage.addEventListener('pointerup', () => (dragging = false));

  // Click backdrop (not the image) to close.
  els.stage.addEventListener('click', (e) => {
    if (e.target === els.stage) close();
  });

  // Keyboard shortcuts.
  document.addEventListener('keydown', (e) => {
    if (els.box.classList.contains('hidden')) return;
    if (e.key === 'Escape') close();
    if (e.key === '+' || e.key === '=') zoom(1.2);
    if (e.key === '-') zoom(0.83);
    if (e.key === '0') reset();
  });
}

function zoom(factor) {
  scale = Math.min(8, Math.max(0.5, scale * factor));
  apply();
}

export function openLightbox(url, caption = '') {
  els.img.src = url;
  els.caption.textContent = caption;
  els.download.href = url;
  els.open.href = url;
  reset();
  els.box.classList.remove('hidden');
}

function close() {
  els.box.classList.add('hidden');
  els.img.src = '';
}
