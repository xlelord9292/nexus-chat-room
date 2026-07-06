/**
 * rooms.js
 * ---------------------------------------------------------------------------
 * The Omegle-style 1:1 matchmaking view. Three states: lobby, searching,
 * active. Handles find / cancel / skip / leave, partner typing, and rendering
 * chat bubbles. Transitions are driven entirely by server events.
 * ---------------------------------------------------------------------------
 */

import { MSG } from './protocol.js';
import { $, escapeHtml, clock, initials } from './ui.js';
import { attachmentHtml } from './render.js';
import { emojify } from './emoji.js';

export class Rooms {
  constructor(ws, app) {
    this.ws = ws;
    this.app = app;
    this.state = 'lobby'; // lobby | searching | active
    this.partner = null;

    this.lobby = $('#room-lobby');
    this.searching = $('#room-searching');
    this.active = $('#room-active');
    this.messages = $('#room-messages');
    this.input = $('#room-input');
    this.typingBar = $('#room-typing');
    this._typingSent = 0;

    this._wireUi();
    this._wireSocket();
  }

  /* ------------------------------------------------------------- ui */
  _wireUi() {
    $('#find-btn').addEventListener('click', () => this.find());
    $('#cancel-find-btn').addEventListener('click', () => this.cancel());
    $('#skip-btn').addEventListener('click', () => this.skip());
    $('#leave-btn').addEventListener('click', () => this.leave());
    $('#room-send-btn').addEventListener('click', () => this.submit());
    $('#room-attach-btn').addEventListener('click', () => this.app.pickFile((file) => this.sendAttachment(file)));

    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        this.submit();
      }
    });
    this.input.addEventListener('input', () => {
      this.input.style.height = 'auto';
      this.input.style.height = Math.min(this.input.scrollHeight, 140) + 'px';
      this._emitTyping();
    });
  }

  /* --------------------------------------------------------- socket */
  _wireSocket() {
    this.ws.on(MSG.ROOM_WAITING, ({ queue }) => {
      this._setState('searching');
      $('#queue-info').textContent = queue > 1 ? `${queue} people waiting` : "You're first in the queue";
    });

    this.ws.on(MSG.ROOM_MATCHED, ({ partner }) => {
      this.partner = partner;
      this.messages.innerHTML = '';
      this._setState('active');
      $('#partner-name').textContent = partner.name;
      const av = $('#partner-avatar');
      av.textContent = initials(partner.name);
      av.style.background = partner.color;
      $('#partner-status').textContent = 'connected';
      $('#partner-status').style.color = '#22c55e';
      this._sysBubble(`You're now chatting with ${partner.name}. Say hi!`);
      this.app.playSound('match');
      this.input.focus();
    });

    this.ws.on(MSG.ROOM_MSG, (m) => this._addBubble(m));

    this.ws.on(MSG.ROOM_TYPING, ({ active }) => {
      this.typingBar.innerHTML = active
        ? `<span class="typing-dots"><i></i><i></i><i></i></span> ${escapeHtml(this.partner?.name || 'Stranger')} is typing`
        : '';
    });

    this.ws.on(MSG.ROOM_LEFT, ({ disconnected }) => {
      $('#partner-status').textContent = disconnected ? 'disconnected' : 'left';
      $('#partner-status').style.color = '#ef4444';
      this._sysBubble(`${this.partner?.name || 'Stranger'} ${disconnected ? 'disconnected' : 'left the chat'}. Finding someone new…`);
      this.partner = null;
      // Auto-requeue for a seamless experience.
      setTimeout(() => {
        if (this.app.currentView === 'rooms') this.find();
      }, 900);
    });
  }

  /* ---------------------------------------------------------- actions */
  find() {
    this.ws.send(MSG.ROOM_FIND);
    this._setState('searching');
  }
  cancel() {
    this.ws.send(MSG.ROOM_CANCEL);
    this._setState('lobby');
  }
  skip() {
    this._sysBubble('Skipping… searching for someone new.');
    this.ws.send(MSG.ROOM_SKIP);
    this._setState('searching');
    this.partner = null;
  }
  leave() {
    this.ws.send(MSG.ROOM_CANCEL);
    this.partner = null;
    this._setState('lobby');
  }

  submit() {
    const raw = this.input.value.trim();
    if (!raw || !this.partner) return;
    this.ws.send(MSG.ROOM_MSG, { text: emojify(raw) });
    this.input.value = '';
    this.input.style.height = 'auto';
  }

  sendAttachment(file) {
    if (!this.partner) return;
    this.ws.send(MSG.ROOM_MSG, { text: '', attachment: file });
  }

  _emitTyping() {
    const now = Date.now();
    if (now - this._typingSent > 1500) {
      this.ws.send(MSG.ROOM_TYPING, { active: true });
      this._typingSent = now;
      clearTimeout(this._typingStop);
      this._typingStop = setTimeout(() => this.ws.send(MSG.ROOM_TYPING, { active: false }), 2000);
    }
  }

  /* --------------------------------------------------------- render */
  _addBubble(m) {
    const div = document.createElement('div');
    div.className = `bubble bubble--${m.from}`;
    const text = m.text ? escapeHtml(m.text.replace(/<[^>]+>/g, '')) : '';
    div.innerHTML = `${text}${attachmentHtml(m.attachment)}<span class="bubble__time">${clock(m.ts)}</span>`;
    div.querySelector('[data-lightbox]')?.addEventListener('click', (e) =>
      this.app.openLightbox(e.target.dataset.lightbox, e.target.dataset.name),
    );
    this.messages.appendChild(div);
    this.messages.scrollTop = this.messages.scrollHeight;
  }

  _sysBubble(text) {
    const div = document.createElement('div');
    div.className = 'msg msg--system';
    div.innerHTML = `<span class="msg__sys">${escapeHtml(text)}</span>`;
    this.messages.appendChild(div);
    this.messages.scrollTop = this.messages.scrollHeight;
  }

  _setState(state) {
    this.state = state;
    this.lobby.classList.toggle('hidden', state !== 'lobby');
    this.searching.classList.toggle('hidden', state !== 'searching');
    this.active.classList.toggle('hidden', state !== 'active');
  }

  /** Called when navigating away from the rooms view. */
  onLeaveView() {
    if (this.state === 'searching') this.cancel();
  }
}

export default Rooms;
