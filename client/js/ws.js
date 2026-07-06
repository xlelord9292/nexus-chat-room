/**
 * ws.js
 * ---------------------------------------------------------------------------
 * A resilient WebSocket client wrapper providing:
 *   • Automatic reconnection with exponential backoff + jitter.
 *   • A ping/pong latency probe (round-trip time shown in the UI).
 *   • A tiny type-based event bus (`on(type, handler)`).
 *   • A send queue so messages fired while briefly disconnected aren't lost.
 *
 * It emits lifecycle events: 'state' (connecting|open|closed|error) and
 * 'latency' (ms), plus one event per protocol message type.
 * ---------------------------------------------------------------------------
 */

import { MSG } from './protocol.js';

export class WSClient {
  constructor(url) {
    this.url = url;
    this.ws = null;
    this.handlers = new Map(); // type -> Set<fn>
    this.queue = []; // frames buffered while offline
    this.state = 'idle';
    this.retries = 0;
    this.maxRetries = Infinity;
    this.forcedClose = false;
    this.latency = null;
    this._pingTimer = null;
    this._pingSentAt = 0;
  }

  /* -------------------------------------------------- event bus */
  on(type, fn) {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type).add(fn);
    return () => this.handlers.get(type)?.delete(fn);
  }
  _emit(type, data) {
    this.handlers.get(type)?.forEach((fn) => {
      try {
        fn(data);
      } catch (err) {
        console.error(`[ws] handler error for ${type}`, err);
      }
    });
  }

  /* -------------------------------------------------- connection */
  connect() {
    this.forcedClose = false;
    this._setState('connecting');
    try {
      this.ws = new WebSocket(this.url);
    } catch (err) {
      this._scheduleReconnect();
      return;
    }

    this.ws.addEventListener('open', () => {
      this.retries = 0;
      this._setState('open');
      this._flushQueue();
      this._startPing();
    });

    this.ws.addEventListener('message', (ev) => this._onMessage(ev.data));

    this.ws.addEventListener('close', () => {
      this._stopPing();
      this._setState('closed');
      if (!this.forcedClose) this._scheduleReconnect();
    });

    this.ws.addEventListener('error', () => {
      this._setState('error');
      // 'close' will follow and trigger reconnect.
    });
  }

  _onMessage(raw) {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    // Handle latency pong internally.
    if (msg.t === MSG.PONG) {
      if (this._pingSentAt) {
        this.latency = Date.now() - this._pingSentAt;
        this._emit('latency', this.latency);
      }
      return;
    }
    this._emit(msg.t, msg.d || {});
    this._emit('*', msg);
  }

  /* -------------------------------------------------- send */
  send(type, data = {}, id) {
    const frame = JSON.stringify(id ? { t: type, d: data, id } : { t: type, d: data });
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(frame);
    } else {
      // Buffer non-ephemeral frames; drop typing/ping while offline.
      if (type !== MSG.TYPING && type !== MSG.PING) this.queue.push(frame);
    }
  }

  _flushQueue() {
    while (this.queue.length && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(this.queue.shift());
    }
  }

  /* -------------------------------------------------- heartbeat */
  _startPing() {
    this._stopPing();
    this._pingTimer = setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this._pingSentAt = Date.now();
        this.send(MSG.PING, { t: this._pingSentAt });
      }
    }, 10000);
  }
  _stopPing() {
    if (this._pingTimer) clearInterval(this._pingTimer);
    this._pingTimer = null;
  }

  /* -------------------------------------------------- reconnect */
  _scheduleReconnect() {
    if (this.forcedClose || this.retries >= this.maxRetries) return;
    this.retries++;
    // Exponential backoff, capped at 12s, with jitter to avoid thundering herd.
    const base = Math.min(12000, 500 * 2 ** Math.min(this.retries, 5));
    const delay = base + Math.random() * 400;
    this._emit('reconnecting', { attempt: this.retries, delay });
    setTimeout(() => this.connect(), delay);
  }

  close() {
    this.forcedClose = true;
    this._stopPing();
    this.ws?.close(1000, 'client closing');
  }

  _setState(state) {
    this.state = state;
    this._emit('state', state);
  }
}

export default WSClient;
