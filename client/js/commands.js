/**
 * commands.js
 * ---------------------------------------------------------------------------
 * A slash-command system with an autocomplete palette. Commands can:
 *   • run locally (e.g. /theme, /clear, /shrug)
 *   • send a protocol message (e.g. /ai streams an answer into global chat)
 *
 * `execute(raw)` returns true if the input was a handled command (so the chat
 * controller knows not to send it as a normal message).
 * ---------------------------------------------------------------------------
 */

import { MSG, CHANNEL } from './protocol.js';
import { $, escapeHtml, clock } from './ui.js';
import store from './store.js';

export class Commands {
  constructor(ws, app) {
    this.ws = ws;
    this.app = app;
    this.hint = $('#slash-hint');
    this.activeIndex = 0;

    /** Command registry. Each has {name, desc, args?, run(argstr)}. */
    this.registry = [
      { name: 'help', desc: 'Show all available commands', run: () => this._help() },
      { name: 'clear', desc: 'Clear your chat view', run: () => this.app.chat.clear() },
      { name: 'me', desc: 'Send an action message', args: '<action>', run: (a) => this._me(a) },
      { name: 'shrug', desc: 'Append ¯\\_(ツ)_/¯', run: (a) => this._append(a, '¯\\_(ツ)_/¯') },
      { name: 'tableflip', desc: 'Append (╯°□°)╯︵ ┻━┻', run: (a) => this._append(a, '(╯°□°)╯︵ ┻━┻') },
      { name: 'unflip', desc: 'Append ┬─┬ ノ( ゜-゜ノ)', run: (a) => this._append(a, '┬─┬ ノ( ゜-゜ノ)') },
      { name: 'giphy', desc: 'Post a GIF by keyword', args: '<keyword>', run: (a) => this._giphy(a) },
      { name: 'ping', desc: 'Show your connection latency', run: () => this._ping() },
      { name: 'online', desc: 'Show the online user count', run: () => this._online() },
      { name: 'users', desc: 'List online users', run: () => this._users() },
      { name: 'rooms', desc: 'Jump to random rooms', run: () => this.app.setView('rooms') },
      { name: 'time', desc: 'Show the current time', run: () => this._local(`🕐 ${new Date().toLocaleString()}`) },
      { name: 'theme', desc: 'Toggle light/dark theme', run: () => this.app.toggleTheme() },
      { name: 'settings', desc: 'Open the settings panel', run: () => this.app.openSettings() },
      { name: 'ai', desc: 'Ask the AI (streams to chat)', args: '<prompt>', run: (a) => this._ai(a) },
    ];
  }

  /* ------------------------------------------------------ autocomplete */
  onInput(input) {
    const v = input.value;
    if (!v.startsWith('/') || v.includes(' ')) {
      this.hideHint();
      return;
    }
    const q = v.slice(1).toLowerCase();
    const matches = this.registry.filter((c) => c.name.startsWith(q));
    if (!matches.length) {
      this.hideHint();
      return;
    }
    this.activeIndex = 0;
    this._matches = matches;
    this.hint.innerHTML = matches
      .map(
        (c, i) => `<div class="slash-item ${i === 0 ? 'is-active' : ''}" data-i="${i}">
          <code>/${c.name}</code> <span>${escapeHtml(c.desc)}${c.args ? ' · ' + c.args : ''}</span>
        </div>`,
      )
      .join('');
    this.hint.classList.remove('hidden');
    this.hint.querySelectorAll('.slash-item').forEach((el) =>
      el.addEventListener('click', () => {
        input.value = '/' + matches[Number(el.dataset.i)].name + ' ';
        this.hideHint();
        input.focus();
      }),
    );
  }

  handleKeydown(e, input) {
    if (this.hint.classList.contains('hidden')) return false;
    const items = this.hint.querySelectorAll('.slash-item');
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      this.activeIndex =
        (this.activeIndex + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items.forEach((el, i) => el.classList.toggle('is-active', i === this.activeIndex));
      return true;
    }
    if (e.key === 'Tab' || (e.key === 'Enter' && this._matches)) {
      e.preventDefault();
      input.value = '/' + this._matches[this.activeIndex].name + ' ';
      this.hideHint();
      return true;
    }
    if (e.key === 'Escape') {
      this.hideHint();
      return true;
    }
    return false;
  }

  hideHint() {
    this.hint.classList.add('hidden');
    this._matches = null;
  }

  /* --------------------------------------------------------- execute */
  execute(raw) {
    const [word, ...rest] = raw.slice(1).split(' ');
    const cmd = this.registry.find((c) => c.name === word.toLowerCase());
    if (!cmd) {
      this._local(`❓ Unknown command: /${escapeHtml(word)} — try /help`);
      return true;
    }
    this.hideHint();
    cmd.run(rest.join(' ').trim());
    return true;
  }

  /* ---------------------------------------------------- implementations */
  _local(text) {
    // Render a local-only system line in the global chat.
    this.app.chat.addSystem({ text });
  }

  _help() {
    const lines = this.registry.map((c) => `/${c.name}${c.args ? ' ' + c.args : ''} — ${c.desc}`).join('\n');
    this._local('Available commands:\n' + lines);
  }

  _me(action) {
    if (!action) return this._local('Usage: /me <action>');
    this.ws.send(MSG.CHAT, { text: `*${this.app.me?.username || 'someone'} ${action}*` });
  }

  _append(existing, suffix) {
    const text = (existing ? existing + ' ' : '') + suffix;
    this.ws.send(MSG.CHAT, { text });
  }

  _giphy(keyword) {
    // We don't call a third-party API (privacy + no keys); instead we post a
    // deterministic placeholder so the feature is self-contained & offline.
    const kw = keyword || 'random';
    this._local(`🎞️ /giphy "${escapeHtml(kw)}" — GIF search is a stub in this open-source build. Wire it to your preferred provider in commands.js.`);
  }

  _ping() {
    const ms = this.ws.latency;
    this._local(`🏓 Pong! Round-trip latency: ${ms != null ? ms + ' ms' : 'measuring…'}`);
  }

  _online() {
    this._local(`👥 ${$('#online-count').textContent} users online`);
  }

  _users() {
    const names = [...document.querySelectorAll('#userlist .userlist__item')].map((el) => el.textContent.trim());
    this._local('Online: ' + (names.join(', ') || 'just you'));
  }

  _ai(prompt) {
    if (!this.app.ai.enabled) {
      this._local('🤖 The AI assistant is disabled on this server.');
      return;
    }
    if (!prompt) {
      this._local('Usage: /ai <your question>');
      return;
    }
    this._local(`🤖 Asking the AI: "${escapeHtml(prompt)}"…`);
    // Stream the answer straight into global chat for everyone to see.
    this.ws.send(MSG.AI_ASK, {
      requestId: 'ai_' + Math.random().toString(36).slice(2, 8),
      prompt,
      channel: CHANNEL.GLOBAL,
    });
  }
}

export default Commands;
