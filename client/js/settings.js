/**
 * settings.js
 * ---------------------------------------------------------------------------
 * Builds the settings drawer from a declarative schema and binds each control
 * to the persistent `store`. Also shows a live AI backend health indicator.
 * ---------------------------------------------------------------------------
 */

import { $, escapeHtml } from './ui.js';
import store from './store.js';

export class Settings {
  constructor(app) {
    this.app = app;
    this.body = $('#settings-body');
    this.drawer = $('#settings');
    this._built = false;

    $('#settings-btn').addEventListener('click', () => this.open());
    this.drawer.querySelectorAll('[data-close]').forEach((el) =>
      el.addEventListener('click', () => this.close()),
    );
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !this.drawer.classList.contains('hidden')) this.close();
    });
  }

  open() {
    if (!this._built) this._build();
    this.drawer.classList.remove('hidden');
    this._refreshAiHealth();
  }
  close() {
    this.drawer.classList.add('hidden');
  }

  _build() {
    const info = this.app.serverInfo || {};
    const s = store.state;
    this.body.innerHTML = `
      <div class="settings-group">
        <div class="settings-group__title">Appearance</div>
        ${toggle('theme-dark', 'Dark mode', 'Switch between light and dark.', s.theme === 'dark')}
        ${toggle('animations', 'Animations', 'Background & transition effects.', s.animations)}
      </div>

      <div class="settings-group">
        <div class="settings-group__title">Notifications</div>
        ${toggle('sound', 'Message sounds', 'Play a subtle blip on new messages.', s.sound)}
        ${toggle('notifications', 'Desktop notifications', 'Notify when the tab is in the background.', s.notifications)}
      </div>

      <div class="settings-group">
        <div class="settings-group__title">Chat</div>
        ${toggle('enterToSend', 'Enter to send', 'Off = Enter makes a new line.', s.enterToSend)}
        ${toggle('readReceipts', 'Read receipts', 'Let partners see when you have read.', s.readReceipts)}
      </div>

      <div class="settings-group">
        <div class="settings-group__title">Connection</div>
        ${field('wsUrl', 'WebSocket URL', s.wsUrl || defaultWsUrl(), 'Advanced: point the UI at another server.')}
      </div>

      <div class="settings-group">
        <div class="settings-group__title">AI · llama.cpp</div>
        <div class="setting">
          <div><div class="setting__label">Assistant status</div><div class="setting__desc">${info.ai?.assistant ? 'Enabled on server' : 'Disabled on server'}</div></div>
          <span class="ai-status" id="ai-health"><span class="dot"></span> checking…</span>
        </div>
        <div class="setting"><div class="setting__label">Moderation</div><span class="chip">${info.ai?.moderation ? 'ON' : 'OFF'}</span></div>
        <div class="setting"><div class="setting__label">Vision moderation</div><span class="chip">${info.ai?.vision ? 'ON' : 'OFF'}</span></div>
        <div class="setting"><div class="setting__label">Model</div><span class="chip">${escapeHtml(info.ai?.model || '—')}</span></div>
        ${range('temperature', 'Temperature', s.temperature, 0, 1.5, 0.05)}
        ${range('maxTokens', 'Max tokens', s.maxTokens, 128, 4096, 128)}
        <p class="muted">AI parameters are applied per request where supported. Server config in <code>.env</code> is authoritative.</p>
      </div>

      <div class="settings-group">
        <div class="settings-group__title">About</div>
        <p class="muted">Nexus · Chat Room With WebSocket — v1.0.0. Open source under MIT.
        <a href="https://github.com/xlelord9292" target="_blank" rel="noopener">GitHub ↗</a></p>
        <a class="btn btn--ghost btn--block" href="/admin" target="_blank" rel="noopener">Open Admin Dashboard ↗</a>
      </div>
    `;

    this._bind();
    this._built = true;
  }

  _bind() {
    // Toggles
    bindToggle('theme-dark', (on) => this.app.setTheme(on ? 'dark' : 'light'));
    bindToggle('animations', (on) => {
      store.set('animations', on);
      document.body.classList.toggle('no-anim', !on);
    });
    bindToggle('sound', (on) => store.set('sound', on));
    bindToggle('notifications', async (on) => {
      store.set('notifications', on);
      if (on) await this.app.enableNotifications();
    });
    bindToggle('enterToSend', (on) => store.set('enterToSend', on));
    bindToggle('readReceipts', (on) => store.set('readReceipts', on));

    // Fields
    bindField('wsUrl', (v) => store.set('wsUrl', v.trim()));

    // Ranges
    bindRange('temperature', (v) => store.set('temperature', Number(v)));
    bindRange('maxTokens', (v) => store.set('maxTokens', Number(v)));
  }

  async _refreshAiHealth() {
    const el = $('#ai-health');
    if (!el) return;
    try {
      const res = await fetch('/api/ai/health');
      const data = await res.json();
      if (!data.enabled) {
        el.className = 'ai-status';
        el.innerHTML = '<span class="dot"></span> disabled';
      } else if (data.reachable) {
        el.className = 'ai-status is-ok';
        el.innerHTML = '<span class="dot"></span> reachable';
      } else {
        el.className = 'ai-status is-bad';
        el.innerHTML = '<span class="dot"></span> unreachable';
      }
    } catch {
      el.className = 'ai-status is-bad';
      el.innerHTML = '<span class="dot"></span> error';
    }
  }
}

/* ------------------------------------------------------- html builders */
function toggle(id, label, desc, checked) {
  return `<div class="setting">
    <div><div class="setting__label">${label}</div><div class="setting__desc">${desc}</div></div>
    <label class="switch">
      <input type="checkbox" id="set-${id}" ${checked ? 'checked' : ''}/>
      <span class="switch__slider"></span>
    </label>
  </div>`;
}
function field(id, label, value, desc) {
  return `<div class="setting setting--stack">
    <div class="setting__label">${label}</div>
    <input class="setting__input" id="set-${id}" value="${escapeHtml(value)}" placeholder="${escapeHtml(value)}"/>
    <div class="setting__desc">${desc}</div>
  </div>`;
}
function range(id, label, value, min, max, step) {
  return `<div class="setting">
    <div class="setting__label">${label} <span class="muted" id="set-${id}-val">${value}</span></div>
    <input class="range" type="range" id="set-${id}" min="${min}" max="${max}" step="${step}" value="${value}"/>
  </div>`;
}
function bindToggle(id, fn) {
  const el = $(`#set-${id}`);
  el?.addEventListener('change', () => fn(el.checked));
}
function bindField(id, fn) {
  const el = $(`#set-${id}`);
  el?.addEventListener('change', () => fn(el.value));
}
function bindRange(id, fn) {
  const el = $(`#set-${id}`);
  const out = $(`#set-${id}-val`);
  el?.addEventListener('input', () => {
    if (out) out.textContent = el.value;
    fn(el.value);
  });
}
function defaultWsUrl() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.host}/ws`;
}

export default Settings;
