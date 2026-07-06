/**
 * ai.js
 * ---------------------------------------------------------------------------
 * The AI Assistant view. Streams responses token-by-token over the WebSocket,
 * renders Markdown live (with a blinking cursor), and supports Stop, Regenerate
 * and Copy. Also exposes `askInline()` used by the `/ai` slash command so the
 * global chat can trigger a streamed answer.
 * ---------------------------------------------------------------------------
 */

import { MSG, CHANNEL } from './protocol.js';
import { $, renderMarkdown, escapeHtml } from './ui.js';

export class AI {
  constructor(ws, app) {
    this.ws = ws;
    this.app = app;
    this.el = $('#ai-messages');
    this.input = $('#ai-input');
    this.enabled = false;
    this.current = null; // { requestId, node, buffer }
    this.lastPrompt = '';

    this._wireUi();
    this._wireSocket();
  }

  setEnabled(on) {
    this.enabled = on;
    $('#nav-ai').hidden = !on;
    $('#onboard-ai-chip').hidden = !on;
  }

  _wireUi() {
    $('#ai-send-btn').addEventListener('click', () => this.submit());
    $('#ai-stop-btn').addEventListener('click', () => this.stop());
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        this.submit();
      }
    });
    this.input.addEventListener('input', () => {
      this.input.style.height = 'auto';
      this.input.style.height = Math.min(this.input.scrollHeight, 160) + 'px';
    });
    // Suggestion chips.
    this.el.querySelectorAll('[data-prompt]').forEach((chip) =>
      chip.addEventListener('click', () => {
        this.input.value = chip.dataset.prompt;
        this.submit();
      }),
    );
  }

  _wireSocket() {
    this.ws.on(MSG.AI_START, ({ requestId, channel }) => {
      if (channel === CHANNEL.GLOBAL) return; // handled inline in chat
      this._beginResponse(requestId);
    });
    this.ws.on(MSG.AI_TOKEN, ({ requestId, delta }) => {
      if (this.current?.requestId === requestId) this._appendToken(delta);
    });
    this.ws.on(MSG.AI_DONE, ({ requestId }) => {
      if (this.current?.requestId === requestId) this._finishResponse();
    });
    this.ws.on(MSG.AI_ERROR, ({ message }) => {
      this._finishResponse();
      this.app.toast(message || 'AI request failed', { type: 'error', title: 'AI' });
    });
  }

  /* --------------------------------------------------------- send/recv */
  submit() {
    const prompt = this.input.value.trim();
    if (!prompt || this.current) return;
    if (!this.enabled) {
      this.app.toast('AI assistant is disabled on this server.', { type: 'warn' });
      return;
    }
    this._clearWelcome();
    this.lastPrompt = prompt;
    this._addUserMessage(prompt);
    this.input.value = '';
    this.input.style.height = 'auto';

    const requestId = 'ai_' + Math.random().toString(36).slice(2, 8);
    this.ws.send(MSG.AI_ASK, { requestId, prompt, channel: CHANNEL.AI });
  }

  regenerate() {
    if (!this.lastPrompt || this.current) return;
    const requestId = 'ai_' + Math.random().toString(36).slice(2, 8);
    this.ws.send(MSG.AI_ASK, { requestId, prompt: this.lastPrompt, channel: CHANNEL.AI });
  }

  stop() {
    if (this.current) {
      this.ws.send(MSG.AI_CANCEL, { requestId: this.current.requestId });
      this._finishResponse();
    }
  }

  _clearWelcome() {
    this.el.querySelector('.ai-welcome')?.remove();
  }

  _addUserMessage(text) {
    const div = document.createElement('div');
    div.className = 'ai-msg ai-msg--user';
    div.innerHTML = `
      <div class="ai-msg__avatar">🧑</div>
      <div class="ai-msg__content">
        <div class="ai-msg__name">You</div>
        <div class="md"><p>${escapeHtml(text)}</p></div>
      </div>`;
    this.el.appendChild(div);
    this.el.scrollTop = this.el.scrollHeight;
  }

  _beginResponse(requestId) {
    const div = document.createElement('div');
    div.className = 'ai-msg ai-msg--bot';
    div.innerHTML = `
      <div class="ai-msg__avatar">🤖</div>
      <div class="ai-msg__content">
        <div class="ai-msg__name">${escapeHtml(this.app.serverInfo?.aiModel || 'Assistant')}</div>
        <div class="md stream-cursor"><span class="thinking"><span class="typing-dots"><i></i><i></i><i></i></span> thinking…</span></div>
        <div class="ai-msg__toolbar hidden">
          <button data-act="copy">⧉ Copy</button>
          <button data-act="regen">↻ Regenerate</button>
        </div>
      </div>`;
    this.el.appendChild(div);
    const node = div.querySelector('.md');
    this.current = { requestId, node, buffer: '', div };
    $('#ai-send-btn').classList.add('hidden');
    $('#ai-stop-btn').classList.remove('hidden');
    this.el.scrollTop = this.el.scrollHeight;
  }

  _appendToken(delta) {
    if (!this.current) return;
    // First token clears the "thinking" placeholder.
    if (this.current.buffer === '') this.current.node.innerHTML = '';
    this.current.buffer += delta;
    // Re-render markdown for the whole buffer (cheap for typical lengths).
    this.current.node.innerHTML = renderMarkdown(this.current.buffer);
    this.current.node.classList.add('stream-cursor');
    const nearBottom = this.el.scrollHeight - this.el.scrollTop - this.el.clientHeight < 160;
    if (nearBottom) this.el.scrollTop = this.el.scrollHeight;
  }

  _finishResponse() {
    if (!this.current) return;
    const { node, buffer, div } = this.current;
    node.classList.remove('stream-cursor');
    if (buffer.trim() === '') node.innerHTML = '<p class="muted">(stopped)</p>';
    // Wire toolbar.
    const toolbar = div.querySelector('.ai-msg__toolbar');
    toolbar.classList.remove('hidden');
    toolbar.querySelector('[data-act="copy"]').addEventListener('click', () => {
      navigator.clipboard?.writeText(buffer);
      this.app.toast('Response copied', { type: 'success' });
    });
    toolbar.querySelector('[data-act="regen"]').addEventListener('click', () => {
      div.remove();
      this.regenerate();
    });
    // Wire code-copy buttons.
    node.querySelectorAll('.copy-code').forEach((btn) =>
      btn.addEventListener('click', () => {
        navigator.clipboard?.writeText(btn.nextElementSibling.textContent);
        btn.textContent = 'copied!';
        setTimeout(() => (btn.textContent = 'copy'), 1200);
      }),
    );
    this.current = null;
    $('#ai-send-btn').classList.remove('hidden');
    $('#ai-stop-btn').classList.add('hidden');
  }

  focus() {
    this.input?.focus();
  }
}

export default AI;
