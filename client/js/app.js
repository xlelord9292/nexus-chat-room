/**
 * app.js
 * ---------------------------------------------------------------------------
 * The application orchestrator. Boots the UI, opens the WebSocket, wires the
 * feature controllers (Chat / Rooms / AI / Commands / Settings), and exposes a
 * small `app` facade that those controllers call back into.
 * ---------------------------------------------------------------------------
 */

import { MSG } from './protocol.js';
import WSClient from './ws.js';
import store from './store.js';
import { $, $$, toast, blip, requestNotifications } from './ui.js';
import { initParticles } from './particles.js';
import { initLightbox, openLightbox } from './lightbox.js';
import { mountEmojiPicker } from './emoji.js';
import Chat from './chat.js';
import Rooms from './rooms.js';
import AI from './ai.js';
import Commands from './commands.js';
import Settings from './settings.js';

class App {
  constructor() {
    this.me = null;
    this.serverInfo = null;
    this.currentView = 'global';
    this.ws = null;
  }

  /* ============================================================== boot */
  async boot() {
    this._applyStoredPreferences();
    initLightbox();
    this._initParticles();

    // Build the WebSocket URL (user override or same-origin default).
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const url = store.get('wsUrl') || `${proto}://${location.host}/ws`;
    this.ws = new WSClient(url);

    // Controllers.
    this.chat = new Chat(this.ws, this);
    this.rooms = new Rooms(this.ws, this);
    this.ai = new AI(this.ws, this);
    this.commands = new Commands(this.ws, this);
    this.settings = new Settings(this);

    this._wireSocketLifecycle();
    this._wireChrome();
    this._wireOnboarding();
    this._wireKeyboard();
    this._wireFileUploads();
    this._wireEmoji();

    this.ws.connect();

    // Fetch public server config so we can toggle AI features up-front.
    try {
      const cfg = await (await fetch('/api/config')).json();
      this.serverInfo = { ...cfg, aiModel: cfg.ai?.model };
      this.ai.setEnabled(!!cfg.ai?.assistant);
    } catch {
      /* server config optional; HELLO also carries capabilities */
    }
  }

  /* ==================================================== socket lifecycle */
  _wireSocketLifecycle() {
    const status = $('#conn-status');
    const label = status.querySelector('.conn__label');

    this.ws.on('state', (state) => {
      status.dataset.state = state === 'open' ? 'open' : state;
      label.textContent =
        state === 'open' ? 'connected' : state === 'connecting' ? 'connecting' : state === 'closed' ? 'offline' : state;
      if (state === 'open') this._hideLoader();
    });

    this.ws.on('reconnecting', ({ attempt }) => {
      if (attempt === 1) toast('Connection lost — reconnecting…', { type: 'warn', title: 'Network' });
    });

    this.ws.on('latency', (ms) => {
      $('#latency').textContent = `${ms} ms`;
    });

    this.ws.on(MSG.HELLO, (d) => {
      this.serverInfo = { ...this.serverInfo, ...d.server };
      this.ai.setEnabled(!!d.server?.ai);
      // If we've already picked a username (reconnect), re-identify.
      if (this.me?.username) this.ws.send(MSG.IDENTIFY, { username: this.me.username });
    });

    this.ws.on(MSG.READY, (d) => {
      this.me = { id: d.id, username: d.username, color: d.color };
      this.chat.setMe(this.me);
      this._enterApp();
    });

    this.ws.on(MSG.ERROR, (d) => toast(d.message || 'Server error', { type: 'error' }));
    this.ws.on(MSG.MOD_EVENT, () => {}); // admins consume these on the dashboard
  }

  /* ============================================================= chrome */
  _wireChrome() {
    // View navigation.
    $$('.nav__item').forEach((btn) =>
      btn.addEventListener('click', () => this.setView(btn.dataset.view)),
    );
    // Mobile sidebar toggle.
    $('#menu-btn')?.addEventListener('click', () => $('#sidebar').classList.toggle('is-open'));
    // Theme + sound.
    $('#theme-btn').addEventListener('click', () => this.toggleTheme());
    $('#sound-btn').addEventListener('click', () => {
      const on = !store.get('sound');
      store.set('sound', on);
      document.body.classList.toggle('is-muted', !on);
      toast(on ? 'Sounds on' : 'Sounds muted', { type: 'info' });
    });
  }

  setView(view) {
    if (view === this.currentView) return;
    if (this.currentView === 'rooms') this.rooms.onLeaveView();
    this.currentView = view;

    $$('.nav__item').forEach((b) => b.classList.toggle('is-active', b.dataset.view === view));
    $$('.view').forEach((v) => v.classList.toggle('is-active', v.dataset.view === view));
    $('#sidebar').classList.remove('is-open');

    const titles = { global: 'Global Chat', rooms: 'Random Rooms', ai: 'AI Assistant' };
    $('#topbar-title').textContent = titles[view] || 'Chat';

    if (view === 'global') this.chat.focus();
    if (view === 'ai') this.ai.focus();
  }

  /* ========================================================= onboarding */
  _wireOnboarding() {
    const form = $('#onboard-form');
    const input = $('#username-input');
    $('#dice-btn').addEventListener('click', () => {
      input.value = randomName();
      input.focus();
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const username = input.value.trim();
      if (!username) return;
      this.me = { username };
      this.ws.send(MSG.IDENTIFY, { username });
    });
  }

  _hideLoader() {
    const loader = $('#loader');
    if (loader.classList.contains('is-hidden')) return;
    loader.classList.add('is-hidden');
    // Show onboarding once connected (if not already identified).
    if (!this.me?.id) $('#onboard').classList.remove('hidden');
  }

  _enterApp() {
    $('#onboard').classList.add('hidden');
    $('#app').classList.remove('hidden');
    this.chat.focus();
    if (store.get('notifications')) this.enableNotifications();
  }

  /* ========================================================== keyboard */
  _wireKeyboard() {
    document.addEventListener('keydown', (e) => {
      const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName);

      // Global shortcuts (ignore while typing, except a few).
      if (!typing) {
        if (e.key === '1') this.setView('global');
        if (e.key === '2') this.setView('rooms');
        if (e.key === '3' && this.ai.enabled) this.setView('ai');
        if (e.key === 't') this.toggleTheme();
        if (e.key === '/') {
          e.preventDefault();
          this.chat.focus();
        }
      }
      // Rooms shortcuts.
      if (this.currentView === 'rooms') {
        if (e.key === 'Escape') this.rooms.leave();
        if (e.ctrlKey && e.key === 'ArrowRight') this.rooms.skip();
      }
      if (e.key === 'Escape') $('#emoji-picker').classList.add('hidden');
    });
  }

  /* ========================================================== uploads */
  _wireFileUploads() {
    const fileInput = $('#file-input');
    $('#attach-btn').addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => {
      [...fileInput.files].forEach((f) => this._doUpload(f, (file) => this.chat.sendAttachment(file)));
      fileInput.value = '';
    });

    // Drag & drop onto the global messages area.
    const drop = $('#messages');
    ['dragover', 'dragenter'].forEach((ev) =>
      drop.addEventListener(ev, (e) => {
        e.preventDefault();
        drop.style.outline = '2px dashed var(--brand-2)';
      }),
    );
    ['dragleave', 'drop'].forEach((ev) =>
      drop.addEventListener(ev, (e) => {
        e.preventDefault();
        drop.style.outline = '';
      }),
    );
    drop.addEventListener('drop', (e) => {
      [...e.dataTransfer.files].forEach((f) => this._doUpload(f, (file) => this.chat.sendAttachment(file)));
    });

    // Paste images from clipboard.
    document.addEventListener('paste', (e) => {
      if (this.currentView !== 'global') return;
      const items = [...(e.clipboardData?.items || [])];
      const img = items.find((i) => i.type.startsWith('image/'));
      if (img) this._doUpload(img.getAsFile(), (file) => this.chat.sendAttachment(file));
    });
  }

  /** Public helper used by rooms to pick+upload a file. */
  pickFile(onDone) {
    const input = document.createElement('input');
    input.type = 'file';
    input.onchange = () => {
      if (input.files[0]) this._doUpload(input.files[0], onDone);
    };
    input.click();
  }

  async _doUpload(file, onDone) {
    if (!file) return;
    if (!this.serverInfo?.uploads) {
      toast('Uploads are disabled on this server.', { type: 'warn' });
      return;
    }
    const max = (this.serverInfo?.maxUploadMb || 25) * 1024 * 1024;
    if (file.size > max) {
      toast(`File too large (max ${this.serverInfo.maxUploadMb} MB).`, { type: 'error' });
      return;
    }
    const { uploadFile } = await import('./uploads.js');
    const id = toastProgress(file.name);
    try {
      const descriptor = await uploadFile(this.ws, file, (p) => id.update(p));
      id.done();
      onDone(descriptor);
    } catch (err) {
      id.fail();
      toast(err.message || 'Upload failed', { type: 'error' });
    }
  }

  /* ============================================================ emoji */
  _wireEmoji() {
    const picker = mountEmojiPicker((emoji) => {
      const input = this.currentView === 'rooms' ? $('#room-input') : $('#composer-input');
      input.value += emoji;
      input.focus();
    });
    $('#emoji-btn').addEventListener('click', (e) => picker.toggle(e.currentTarget));
    document.addEventListener('click', (e) => {
      if (!e.target.closest('#emoji-picker') && !e.target.closest('#emoji-btn')) picker.hide();
    });
  }

  /* =========================================================== facade */
  toast(msg, opts) {
    toast(msg, opts);
  }
  playSound(kind) {
    if (store.get('sound')) blip(kind);
  }
  openLightbox(url, name) {
    openLightbox(url, name);
  }
  openSettings() {
    this.settings.open();
  }
  async enableNotifications() {
    const ok = await requestNotifications();
    if (!ok) toast('Notification permission denied.', { type: 'warn' });
    return ok;
  }

  /* ============================================================ theme */
  toggleTheme() {
    this.setTheme(store.get('theme') === 'dark' ? 'light' : 'dark');
  }
  setTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    store.set('theme', theme);
  }

  _applyStoredPreferences() {
    document.documentElement.setAttribute('data-theme', store.get('theme'));
    document.body.classList.toggle('is-muted', !store.get('sound'));
    document.body.classList.toggle('no-anim', !store.get('animations'));
  }

  _initParticles() {
    if (store.get('animations')) initParticles($('#particles'));
  }
}

/* ---------------------------------------------------- upload toast helper */
function toastProgress(name) {
  const host = $('#toasts');
  const el = document.createElement('div');
  el.className = 'toast toast--info';
  el.innerHTML = `<div class="toast__icon">⬆️</div><div class="toast__body">
    <div class="toast__title">Uploading ${name.slice(0, 24)}</div>
    <div class="attach__progress"><div class="attach__bar"></div></div></div>`;
  host.appendChild(el);
  const bar = el.querySelector('.attach__bar');
  return {
    update(p) {
      bar.style.width = Math.round(p * 100) + '%';
    },
    done() {
      el.classList.add('is-out');
      setTimeout(() => el.remove(), 300);
    },
    fail() {
      el.remove();
    },
  };
}

/* ----------------------------------------------------- random usernames */
const ADJ = ['Swift', 'Cosmic', 'Neon', 'Silent', 'Lucky', 'Vivid', 'Quantum', 'Turbo', 'Mellow', 'Rapid', 'Hidden', 'Golden'];
const NOUN = ['Falcon', 'Pixel', 'Nova', 'Comet', 'Raptor', 'Cipher', 'Sprite', 'Photon', 'Nomad', 'Vortex', 'Echo', 'Drift'];
function randomName() {
  return (
    ADJ[Math.floor(Math.random() * ADJ.length)] +
    NOUN[Math.floor(Math.random() * NOUN.length)] +
    Math.floor(Math.random() * 90 + 10)
  );
}

/* ------------------------------------------------------------- kickoff */
const app = new App();
window.__nexus = app; // handy for debugging in the console
app.boot();
