/**
 * chat.js
 * ---------------------------------------------------------------------------
 * The Global Chat controller. Owns the message list DOM, typing indicators,
 * presence/user-list, reactions, edit/delete, replies, and the composer.
 *
 * Rendering is optimised:
 *   • Messages append via a DocumentFragment.
 *   • Consecutive messages from the same author are visually "grouped".
 *   • Auto-scroll only sticks to the bottom when the user is already there,
 *     otherwise a "new messages" pill appears (like Slack/Discord).
 *   • Typing broadcasts are throttled.
 * ---------------------------------------------------------------------------
 */

import { MSG } from './protocol.js';
import { $, escapeHtml, linkify, clock, initials, blip, notify } from './ui.js';
import { attachmentHtml, reactionsHtml } from './render.js';
import { emojify } from './emoji.js';
import store from './store.js';

export class Chat {
  constructor(ws, app) {
    this.ws = ws;
    this.app = app;
    this.el = $('#messages');
    this.typingBar = $('#typing-bar');
    this.input = $('#composer-input');
    this.userlist = $('#userlist');
    this.lastAuthor = null;
    this.typers = new Map(); // id -> {name, timer}
    this.replyTo = null;
    this.me = null;
    this.pinned = true; // is view stuck to bottom?
    this._typingSent = 0;

    this._wireSocket();
    this._wireComposer();
    this._wireScroll();
  }

  setMe(me) {
    this.me = me;
  }

  /* ------------------------------------------------------- socket wiring */
  _wireSocket() {
    this.ws.on(MSG.HISTORY, ({ messages }) => {
      this.el.innerHTML = '';
      this.lastAuthor = null;
      messages.forEach((m) => this.addMessage(m, { silent: true }));
      this._scrollToBottom(true);
    });

    this.ws.on(MSG.CHAT, (m) => this.addMessage(m));
    this.ws.on(MSG.SYSTEM, (m) => this.addSystem(m));
    this.ws.on(MSG.PRESENCE, (p) => this.updatePresence(p));
    this.ws.on(MSG.TYPING, (t) => this.updateTyping(t));
    this.ws.on(MSG.EDIT, (d) => this._applyEdit(d));
    this.ws.on(MSG.DELETE, (d) => this._applyDelete(d));
    this.ws.on(MSG.REACT, (d) => this._applyReactions(d));
    this.ws.on(MSG.MOD_BLOCKED, (d) => {
      this.app.toast(`Message blocked: ${d.reason || d.category}`, { type: 'warn', title: 'Moderation' });
    });
  }

  /* --------------------------------------------------------- composer */
  _wireComposer() {
    const send = $('#send-btn');
    send.addEventListener('click', () => this.submit());

    this.input.addEventListener('keydown', (e) => {
      // Slash-command palette handling is delegated to app/commands.
      if (this.app.commands.handleKeydown(e, this.input)) return;
      if (e.key === 'Enter' && !e.shiftKey && store.get('enterToSend')) {
        e.preventDefault();
        this.submit();
      }
    });

    this.input.addEventListener('input', () => {
      this._autoGrow();
      this._emitTyping();
      this.app.commands.onInput(this.input);
    });
  }

  _autoGrow() {
    const el = this.input;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 180) + 'px';
  }

  submit() {
    const raw = this.input.value.trim();
    if (!raw) return;

    // Slash command? Let the command system handle it.
    if (raw.startsWith('/') && this.app.commands.execute(raw)) {
      this._resetInput();
      return;
    }

    this.ws.send(MSG.CHAT, {
      text: emojify(raw),
      replyTo: this.replyTo ? { id: this.replyTo.id, name: this.replyTo.name, text: this.replyTo.text } : null,
    });
    this._resetInput();
    this.clearReply();
  }

  /** Send an attachment as its own message. */
  sendAttachment(file) {
    this.ws.send(MSG.CHAT, { text: '', attachment: file });
  }

  _resetInput() {
    this.input.value = '';
    this.input.style.height = 'auto';
    this.app.commands.hideHint();
    this._emitTyping(true);
  }

  _emitTyping(stop = false) {
    const now = Date.now();
    if (stop) {
      this.ws.send(MSG.TYPING, { active: false });
      this._typingSent = 0;
      return;
    }
    // Throttle "active" typing frames to at most one per 2s.
    if (now - this._typingSent > 2000) {
      this.ws.send(MSG.TYPING, { active: true });
      this._typingSent = now;
    }
  }

  /* ------------------------------------------------------ reply helpers */
  startReply(msg) {
    this.replyTo = msg;
    const box = $('#reply-preview');
    box.innerHTML = `<span>↩ Replying to <b>${escapeHtml(msg.name)}</b>: ${escapeHtml(
      (msg.text || '').replace(/<[^>]+>/g, '').slice(0, 60),
    )}</span><button class="icon-btn" id="cancel-reply">✕</button>`;
    box.classList.remove('hidden');
    $('#cancel-reply').addEventListener('click', () => this.clearReply());
    this.input.focus();
  }
  clearReply() {
    this.replyTo = null;
    $('#reply-preview').classList.add('hidden');
  }

  /* --------------------------------------------------------- rendering */
  addSystem(m) {
    const div = document.createElement('div');
    div.className = 'msg msg--system';
    div.innerHTML = `<span class="msg__sys">${escapeHtml(m.text)}</span>`;
    this._append(div);
    this.lastAuthor = null;
    if (m.kind === 'join') this.app.playSound('join');
  }

  addMessage(m, { silent = false } = {}) {
    const mine = this.me && m.user?.id === this.me.id;
    const grouped = this.lastAuthor === m.user?.id;
    const div = document.createElement('div');
    div.className = 'msg' + (grouped ? ' msg--grouped' : '') + (mine ? ' msg--mine' : '') + (m.isAi ? ' msg--ai' : '');
    div.dataset.id = m.id;
    div.dataset.uid = m.user?.id || '';

    const replyHtml = m.replyTo
      ? `<div class="msg__reply">↩ ${escapeHtml(m.replyTo.name)}: ${escapeHtml((m.replyTo.text || '').replace(/<[^>]+>/g, '').slice(0, 80))}</div>`
      : '';

    // NOTE: m.text arrives already HTML-escaped from the server; we only
    // linkify it. We never inject raw user input.
    const body = m.text ? linkify(m.text) : '';

    div.innerHTML = `
      <div class="msg__avatar">
        <span class="avatar avatar--sm" style="background:${m.user?.color || 'var(--grad-cool)'}">${initials(m.user?.name)}</span>
      </div>
      <div class="msg__body">
        <div class="msg__head">
          <span class="msg__name" style="color:${m.isAi ? 'var(--brand-2)' : 'inherit'}">${escapeHtml(m.user?.name || 'anon')}</span>
          <span class="msg__time">${clock(m.ts)}</span>
          ${m.flagged ? '<span class="msg__badge" title="Flagged by moderation">flagged</span>' : ''}
          ${m.edited ? '<span class="msg__time">(edited)</span>' : ''}
        </div>
        ${replyHtml}
        <div class="msg__text">${body}</div>
        ${attachmentHtml(m.attachment)}
        ${reactionsHtml(m.reactions)}
      </div>
      <div class="msg__actions">
        <button data-act="react" title="React">😀</button>
        <button data-act="reply" title="Reply">↩</button>
        <button data-act="copy" title="Copy">⧉</button>
        ${mine ? '<button data-act="edit" title="Edit">✎</button><button data-act="delete" title="Delete">🗑</button>' : ''}
      </div>`;

    this._wireMessageActions(div, m);
    this._append(div);
    this.lastAuthor = m.user?.id;

    if (!silent && !mine) {
      this.app.playSound('msg');
      if (document.hidden) notify(m.user?.name || 'New message', (m.text || '').replace(/<[^>]+>/g, ''));
    }
  }

  _wireMessageActions(div, m) {
    div.querySelector('.msg__actions')?.addEventListener('click', (e) => {
      const act = e.target.closest('button')?.dataset.act;
      if (!act) return;
      if (act === 'reply') this.startReply({ id: m.id, name: m.user?.name, text: m.text });
      if (act === 'copy') {
        navigator.clipboard?.writeText((m.raw ?? m.text ?? '').replace(/<[^>]+>/g, ''));
        this.app.toast('Copied to clipboard', { type: 'success' });
      }
      if (act === 'react') this.ws.send(MSG.REACT, { id: m.id, emoji: '👍' });
      if (act === 'edit') this._promptEdit(m);
      if (act === 'delete') this.ws.send(MSG.DELETE, { id: m.id });
    });
    // Reaction toggles.
    div.querySelector('.reactions')?.addEventListener('click', (e) => {
      const emoji = e.target.closest('.reaction')?.dataset.emoji;
      if (emoji) this.ws.send(MSG.REACT, { id: m.id, emoji });
    });
    // Image lightbox.
    div.querySelector('[data-lightbox]')?.addEventListener('click', (e) => {
      this.app.openLightbox(e.target.dataset.lightbox, e.target.dataset.name);
    });
  }

  _promptEdit(m) {
    const current = (m.raw ?? m.text ?? '').replace(/<[^>]+>/g, '');
    const next = prompt('Edit message:', current);
    if (next != null && next.trim() && next !== current) {
      this.ws.send(MSG.EDIT, { id: m.id, text: next.trim() });
    }
  }

  _applyEdit({ id, text }) {
    const el = this.el.querySelector(`.msg[data-id="${id}"] .msg__text`);
    if (el) {
      el.innerHTML = linkify(text);
      const head = el.closest('.msg').querySelector('.msg__head');
      if (head && !head.querySelector('.msg__time--edited')) {
        const span = document.createElement('span');
        span.className = 'msg__time msg__time--edited';
        span.textContent = '(edited)';
        head.appendChild(span);
      }
    }
  }

  _applyDelete({ id }) {
    const el = this.el.querySelector(`.msg[data-id="${id}"]`);
    if (el) {
      el.style.transition = 'opacity .2s, transform .2s';
      el.style.opacity = '0';
      el.style.transform = 'translateX(-10px)';
      setTimeout(() => el.remove(), 200);
    }
  }

  _applyReactions({ id, reactions }) {
    const body = this.el.querySelector(`.msg[data-id="${id}"] .msg__body`);
    if (!body) return;
    body.querySelector('.reactions')?.remove();
    const html = reactionsHtml(reactions);
    if (html) {
      body.insertAdjacentHTML('beforeend', html);
      body.querySelector('.reactions').addEventListener('click', (e) => {
        const emoji = e.target.closest('.reaction')?.dataset.emoji;
        if (emoji) this.ws.send(MSG.REACT, { id, emoji });
      });
    }
  }

  /* --------------------------------------------------------- presence */
  updatePresence({ count, users }) {
    $('#online-count').textContent = count;
    $('#nav-online').textContent = count;
    this.userlist.innerHTML = users
      .map(
        (u) => `<li class="userlist__item">
          <span class="avatar avatar--sm" style="background:${u.color}">${initials(u.name)}</span>
          <span>${escapeHtml(u.name)}</span>
        </li>`,
      )
      .join('');
  }

  updateTyping({ id, username, active }) {
    if (active) {
      if (this.typers.has(id)) clearTimeout(this.typers.get(id).timer);
      const timer = setTimeout(() => {
        this.typers.delete(id);
        this._renderTyping();
      }, 4000);
      this.typers.set(id, { name: username, timer });
    } else {
      const t = this.typers.get(id);
      if (t) clearTimeout(t.timer);
      this.typers.delete(id);
    }
    this._renderTyping();
  }

  _renderTyping() {
    const names = [...this.typers.values()].map((t) => t.name);
    if (!names.length) {
      this.typingBar.innerHTML = '';
      return;
    }
    const label =
      names.length === 1
        ? `${names[0]} is typing`
        : names.length === 2
        ? `${names[0]} and ${names[1]} are typing`
        : `${names.length} people are typing`;
    this.typingBar.innerHTML = `<span class="typing-dots"><i></i><i></i><i></i></span> ${escapeHtml(label)}`;
  }

  /* --------------------------------------------------------- scrolling */
  _wireScroll() {
    this.el.addEventListener(
      'scroll',
      () => {
        const nearBottom = this.el.scrollHeight - this.el.scrollTop - this.el.clientHeight < 120;
        this.pinned = nearBottom;
        $('#scroll-pin').classList.toggle('hidden', nearBottom);
      },
      { passive: true },
    );
    $('#scroll-bottom')?.addEventListener('click', () => this._scrollToBottom(true));
  }

  _append(node) {
    // requestAnimationFrame batches layout with the next paint.
    this.el.appendChild(node);
    if (this.pinned) {
      requestAnimationFrame(() => this._scrollToBottom());
    } else {
      $('#scroll-pin').classList.remove('hidden');
    }
  }

  _scrollToBottom(force = false) {
    this.el.scrollTop = this.el.scrollHeight;
    this.pinned = true;
    $('#scroll-pin').classList.add('hidden');
  }

  clear() {
    this.el.innerHTML = '';
    this.lastAuthor = null;
  }

  focus() {
    this.input?.focus();
  }
}

export default Chat;
