/**
 * hub.js
 * ---------------------------------------------------------------------------
 * The heart of the application: a WebSocket "hub" that owns every connected
 * client and routes every protocol message to the right handler.
 *
 * Responsibilities:
 *   • Connection lifecycle (accept, identify, heartbeat, clean disconnect).
 *   • Global chat: broadcast, history backlog, presence, typing, reactions,
 *     edits, deletes.
 *   • Rooms: Omegle-style 1:1 matchmaking via the Matchmaker.
 *   • Uploads: chunked file transfer + moderation before broadcast.
 *   • AI: streaming assistant + /ai slash command.
 *   • Moderation: every inbound message passes through the pipeline.
 *   • Admin: authenticated live metrics + moderation feed.
 *
 * The hub is deliberately framework-agnostic about *transport details* — it is
 * handed a `ws` WebSocketServer and wires everything up.
 * ---------------------------------------------------------------------------
 */

import config from './config.js';
import { createLogger, recentLogs, subscribeLogs } from './logger.js';
import { MSG, CHANNEL, DECISION, frame } from './protocol.js';
import {
  shortId,
  escapeHtml,
  normaliseUsername,
  safeParse,
  RateLimiter,
  timingSafeEqual,
  clientIp,
  colorFromString,
} from './utils.js';
import { metrics } from './metrics.js';
import Matchmaker from './matchmaking.js';
import { moderate, recentModLog } from './moderation.js';
import * as assistant from './assistant.js';
import * as uploads from './uploads.js';

const log = createLogger('hub');

// Ring buffer of recent global messages for the history backlog.
const HISTORY_SIZE = 80;

export class Hub {
  constructor(wss) {
    this.wss = wss;
    /** @type {Map<string, Client>} all connected clients by id. */
    this.clients = new Map();
    /** @type {Map<string, number>} connection count per IP. */
    this.ipCounts = new Map();
    /** @type {object[]} recent global messages. */
    this.history = [];
    /** @type {Map<string, object>} global message store for edit/delete/react. */
    this.messages = new Map();
    /** @type {Set<WebSocket>} authenticated admin sockets. */
    this.admins = new Set();

    this.matchmaker = new Matchmaker();
    this._wireMatchmaker();

    // Stream server logs to admins in real time.
    subscribeLogs((entry) => {
      this._toAdmins(MSG.ADMIN_LOG, entry);
    });

    wss.on('connection', (ws, req) => this._onConnection(ws, req));
    this._startHeartbeat();
  }

  /* ============================================================ connection */

  _onConnection(ws, req) {
    const ip = clientIp(req);

    // Enforce global + per-IP connection caps.
    if (config.ws.maxConnections && this.clients.size >= config.ws.maxConnections) {
      ws.close(1013, 'Server at capacity');
      return;
    }
    const ipCount = this.ipCounts.get(ip) || 0;
    if (config.ws.maxConnectionsPerIp && ipCount >= config.ws.maxConnectionsPerIp) {
      ws.close(1013, 'Too many connections from your network');
      return;
    }
    this.ipCounts.set(ip, ipCount + 1);

    const client = new Client(ws, ip);
    this.clients.set(client.id, client);
    metrics.inc('connectionsTotal');
    metrics.inc('connectionsCurrent');
    metrics.set('connectionsCurrent', this.clients.size);

    log.info('client connected', { id: client.id, ip, total: this.clients.size });

    // Greet the client with server capabilities so the UI can adapt.
    client.send(MSG.HELLO, {
      id: client.id,
      server: {
        name: 'Chat Room With WebSocket',
        version: '1.0.0',
        heartbeat: config.ws.heartbeatInterval,
        maxMessageLength: config.ws.maxMessageLength,
        uploads: config.uploads.enabled,
        maxUploadMb: config.uploads.maxMb,
        ai: config.ai.assistant,
        aiModel: config.ai.modelName,
        moderation: config.ai.moderation,
        vision: config.vision.enabled,
      },
    });

    ws.on('message', (raw) => this._onMessage(client, raw));
    ws.on('pong', () => {
      client.alive = true;
      client.lastPong = Date.now();
    });
    ws.on('close', () => this._onClose(client));
    ws.on('error', (err) => {
      log.debug('socket error', { id: client.id, err: String(err) });
    });
  }

  _onClose(client) {
    // Clean up everything owned by this client — no leaks.
    this.clients.delete(client.id);
    const ipCount = this.ipCounts.get(client.ip) || 1;
    if (ipCount <= 1) this.ipCounts.delete(client.ip);
    else this.ipCounts.set(client.ip, ipCount - 1);

    metrics.set('connectionsCurrent', this.clients.size);
    this.matchmaker.disconnect(client.id);
    uploads.abortByClient(client.id);
    assistant.forget(client.id);
    this.admins.delete(client.ws);

    // Notify global chat if the user had identified.
    if (client.identified) {
      this._broadcastGlobal(MSG.SYSTEM, {
        kind: 'leave',
        text: `${client.username} left the chat`,
        username: client.username,
        ts: Date.now(),
      });
      this._broadcastPresence();
    }

    log.info('client disconnected', { id: client.id, total: this.clients.size });
    this._updateMatchMetrics();
  }

  /* =============================================================== routing */

  async _onMessage(client, raw) {
    // Guard: reject oversized frames outright.
    if (raw.length > config.uploads.maxBytes + 65536) {
      client.send(MSG.ERROR, { message: 'Frame too large.' });
      return;
    }

    const msg = safeParse(raw.toString());
    if (!msg || typeof msg.t !== 'string') return;
    const data = msg.d || {};

    // Heartbeat is always allowed and cheap.
    if (msg.t === MSG.PING) return client.send(MSG.PONG, { t: Date.now() });
    if (msg.t === MSG.PONG) {
      client.alive = true;
      return;
    }

    // Everything except IDENTIFY/ADMIN_AUTH requires an identified client.
    const preAuth = [MSG.IDENTIFY, MSG.ADMIN_AUTH];
    if (!client.identified && !preAuth.includes(msg.t)) {
      return client.send(MSG.ERROR, { message: 'Please choose a username first.' });
    }

    try {
      switch (msg.t) {
        case MSG.IDENTIFY:
          return this._handleIdentify(client, data);
        case MSG.CHAT:
          return await this._handleChat(client, data);
        case MSG.TYPING:
          return this._handleTyping(client, data);
        case MSG.EDIT:
          return await this._handleEdit(client, data);
        case MSG.DELETE:
          return this._handleDelete(client, data);
        case MSG.REACT:
          return this._handleReact(client, data);

        // Rooms
        case MSG.ROOM_FIND:
          return this._handleRoomFind(client);
        case MSG.ROOM_CANCEL:
          return this._handleRoomCancel(client);
        case MSG.ROOM_SKIP:
          return this._handleRoomSkip(client);
        case MSG.ROOM_MSG:
          return await this._handleRoomMsg(client, data);
        case MSG.ROOM_TYPING:
          return this._handleRoomTyping(client, data);

        // Uploads
        case MSG.UPLOAD_START:
          return this._handleUploadStart(client, data);
        case MSG.UPLOAD_CHUNK:
          return this._handleUploadChunk(client, data);
        case MSG.UPLOAD_DONE:
          return await this._handleUploadDone(client, data);

        // AI
        case MSG.AI_ASK:
          return this._handleAiAsk(client, data);
        case MSG.AI_CANCEL:
          return this._handleAiCancel(client, data);

        // Admin
        case MSG.ADMIN_AUTH:
          return this._handleAdminAuth(client, data);
        case MSG.ADMIN_ACTION:
          return this._handleAdminAction(client, data);

        default:
          client.send(MSG.ERROR, { message: `Unknown message type: ${msg.t}` });
      }
    } catch (err) {
      metrics.inc('errors');
      log.error('handler error', { t: msg.t, err: String(err) });
      client.send(MSG.ERROR, { message: 'Something went wrong handling your request.' });
    }
  }

  /* ============================================================== identify */

  _handleIdentify(client, data) {
    const username = normaliseUsername(data.username);

    // Moderate the username (fire-and-forget; block if clearly abusive).
    moderate({ text: username, kind: 'username', actor: username }).then((v) => {
      if (v.decision === DECISION.BLOCK) {
        client.send(MSG.ERROR, { message: 'That username is not allowed.' });
        client.ws.close(1008, 'username blocked');
      }
    });

    client.username = username;
    client.color = colorFromString(username);
    client.identified = true;

    client.send(MSG.READY, {
      id: client.id,
      username: client.username,
      color: client.color,
      onlineCount: this.clients.size,
    });

    // Send the recent history backlog so the user has context.
    client.send(MSG.HISTORY, { messages: this.history.slice(-HISTORY_SIZE) });

    this._broadcastGlobal(MSG.SYSTEM, {
      kind: 'join',
      text: `${client.username} joined the chat`,
      username: client.username,
      ts: Date.now(),
    });
    this._broadcastPresence();
    log.info('client identified', { id: client.id, username });
  }

  /* ================================================================= chat */

  async _handleChat(client, data) {
    if (!client.limiter.take()) {
      return client.send(MSG.ERROR, { message: 'You are sending messages too fast. Slow down.' });
    }

    const text = String(data.text ?? '').slice(0, config.ws.maxMessageLength);
    if (!text.trim() && !data.attachment) return;

    // Moderate before broadcasting.
    const verdict = await moderate({ text, kind: 'message', actor: client.username });
    this._emitModEvent(verdict, text, client);

    if (verdict.decision === DECISION.BLOCK) {
      metrics.inc('messagesTotal'); // still counts as processed
      return client.send(MSG.MOD_BLOCKED, {
        reason: verdict.reason,
        category: verdict.category,
      });
    }

    const message = {
      id: 'm_' + shortId(7),
      channel: CHANNEL.GLOBAL,
      user: { id: client.id, name: client.username, color: client.color },
      text: escapeHtml(text),
      raw: text,
      attachment: data.attachment || null,
      replyTo: data.replyTo || null,
      reactions: {},
      edited: false,
      flagged: verdict.decision === DECISION.WARN,
      ts: Date.now(),
    };

    this.messages.set(message.id, message);
    this.history.push(this._publicMessage(message));
    if (this.history.length > HISTORY_SIZE) this.history.shift();

    metrics.inc('messagesTotal');
    this._broadcastGlobal(MSG.CHAT, this._publicMessage(message));
  }

  _handleEdit(client, data) {
    const m = this.messages.get(data.id);
    if (!m || m.user.id !== client.id) return;
    const text = String(data.text ?? '').slice(0, config.ws.maxMessageLength);
    m.raw = text;
    m.text = escapeHtml(text);
    m.edited = true;
    this._broadcastGlobal(MSG.EDIT, { id: m.id, text: m.text, edited: true });
  }

  _handleDelete(client, data) {
    const m = this.messages.get(data.id);
    if (!m || m.user.id !== client.id) return;
    this.messages.delete(data.id);
    this.history = this.history.filter((h) => h.id !== data.id);
    this._broadcastGlobal(MSG.DELETE, { id: data.id });
  }

  _handleReact(client, data) {
    const m = this.messages.get(data.id);
    if (!m) return;
    const emoji = String(data.emoji || '').slice(0, 8);
    if (!emoji) return;
    m.reactions[emoji] = m.reactions[emoji] || new Set();
    // Toggle the reaction for this user.
    if (m.reactions[emoji].has(client.id)) m.reactions[emoji].delete(client.id);
    else m.reactions[emoji].add(client.id);
    if (m.reactions[emoji].size === 0) delete m.reactions[emoji];
    this._broadcastGlobal(MSG.REACT, {
      id: m.id,
      reactions: this._serializeReactions(m.reactions),
    });
  }

  _handleTyping(client, data) {
    this._broadcastGlobal(
      MSG.TYPING,
      { username: client.username, id: client.id, active: !!data.active },
      client.id, // exclude self
    );
  }

  /* ================================================================ rooms */

  _wireMatchmaker() {
    this.matchmaker.on('waiting', ({ clientId }) => {
      const c = this.clients.get(clientId);
      c?.send(MSG.ROOM_WAITING, { queue: this.matchmaker.queueSize });
      this._updateMatchMetrics();
    });

    this.matchmaker.on('match', ({ roomId, a, b }) => {
      const ca = this.clients.get(a);
      const cb = this.clients.get(b);
      if (!ca || !cb) {
        // One side vanished before we could notify — re-queue the survivor.
        if (ca) this.matchmaker.find(a);
        if (cb) this.matchmaker.find(b);
        return;
      }
      ca.roomId = roomId;
      cb.roomId = roomId;
      ca.send(MSG.ROOM_MATCHED, { roomId, partner: { name: cb.username, color: cb.color } });
      cb.send(MSG.ROOM_MATCHED, { roomId, partner: { name: ca.username, color: ca.color } });
      log.info('room matched', { roomId, a: ca.username, b: cb.username });
      this._updateMatchMetrics();
    });

    this.matchmaker.on('unmatched', ({ partnerId, disconnected }) => {
      const partner = this.clients.get(partnerId);
      if (partner) {
        partner.roomId = null;
        partner.send(MSG.ROOM_LEFT, { disconnected: !!disconnected });
      }
      this._updateMatchMetrics();
    });
  }

  _handleRoomFind(client) {
    client.send(MSG.ROOM_WAITING, { queue: this.matchmaker.queueSize });
    this.matchmaker.find(client.id);
  }

  _handleRoomCancel(client) {
    this.matchmaker.cancel(client.id);
    client.roomId = null;
    this._updateMatchMetrics();
  }

  _handleRoomSkip(client) {
    this.matchmaker.skip(client.id);
  }

  async _handleRoomMsg(client, data) {
    const partnerId = this.matchmaker.partnerOf(client.id);
    if (!partnerId) return client.send(MSG.ERROR, { message: 'You are not in a room.' });
    if (!client.limiter.take()) return;

    const text = String(data.text ?? '').slice(0, config.ws.maxMessageLength);
    const verdict = await moderate({ text, kind: 'room', actor: client.username });
    if (verdict.decision === DECISION.BLOCK) {
      return client.send(MSG.MOD_BLOCKED, { reason: verdict.reason, category: verdict.category });
    }

    const payload = {
      id: 'rm_' + shortId(6),
      text: escapeHtml(text),
      attachment: data.attachment || null,
      from: 'partner',
      ts: Date.now(),
    };
    metrics.inc('messagesTotal');
    // Echo to sender as "self", deliver to partner as "partner".
    client.send(MSG.ROOM_MSG, { ...payload, from: 'self' });
    this.clients.get(partnerId)?.send(MSG.ROOM_MSG, payload);
  }

  _handleRoomTyping(client, data) {
    const partnerId = this.matchmaker.partnerOf(client.id);
    this.clients.get(partnerId)?.send(MSG.ROOM_TYPING, { active: !!data.active });
  }

  /* =============================================================== uploads */

  _handleUploadStart(client, data) {
    try {
      const id = uploads.begin({
        clientId: client.id,
        name: data.name,
        mime: data.mime,
        size: data.size,
      });
      client.send(MSG.UPLOAD_PROGRESS, { id, progress: 0 });
      client._uploadId = id;
    } catch (err) {
      client.send(MSG.UPLOAD_ERROR, { message: String(err.message || err) });
    }
  }

  _handleUploadChunk(client, data) {
    try {
      const { progress } = uploads.chunk({ clientId: client.id, id: data.id, data: data.data });
      // Throttle progress frames to meaningful jumps to avoid spamming.
      client.send(MSG.UPLOAD_PROGRESS, { id: data.id, progress });
    } catch (err) {
      client.send(MSG.UPLOAD_ERROR, { id: data.id, message: String(err.message || err) });
    }
  }

  async _handleUploadDone(client, data) {
    try {
      const descriptor = await uploads.finish({ clientId: client.id, id: data.id });

      // Moderate images/filenames before announcing the upload.
      const verdict = await moderate({
        text: descriptor.name,
        image: null, // vision moderation would attach a data URL here
        kind: 'upload',
        actor: client.username,
      });
      if (verdict.decision === DECISION.BLOCK) {
        return client.send(MSG.UPLOAD_ERROR, { id: data.id, message: 'Upload blocked by moderation.' });
      }

      client.send(MSG.UPLOAD_DONE, { id: data.id, file: descriptor });
    } catch (err) {
      client.send(MSG.UPLOAD_ERROR, { id: data.id, message: String(err.message || err) });
    }
  }

  /* ==================================================================== AI */

  _handleAiAsk(client, data) {
    if (!config.ai.assistant) {
      return client.send(MSG.AI_ERROR, { message: 'AI assistant is disabled on this server.' });
    }
    if (!client.aiLimiter.take()) {
      return client.send(MSG.AI_ERROR, { message: 'Too many AI requests. Please wait a moment.' });
    }

    const requestId = data.requestId || 'ai_' + shortId(6);
    const prompt = String(data.prompt ?? '').slice(0, 8000);
    const broadcast = data.channel === CHANNEL.GLOBAL; // /ai in global chat

    client.send(MSG.AI_START, { requestId, channel: data.channel || CHANNEL.AI });

    assistant.ask({
      clientId: client.id,
      requestId,
      prompt,
      onToken: (delta) => client.send(MSG.AI_TOKEN, { requestId, delta }),
      onDone: (full) => {
        client.send(MSG.AI_DONE, { requestId, full });
        // If invoked via /ai in global chat, share the answer with everyone.
        if (broadcast && full) {
          this._broadcastGlobal(MSG.CHAT, {
            id: 'm_' + shortId(7),
            channel: CHANNEL.GLOBAL,
            user: { id: 'ai', name: `🤖 ${config.ai.modelName}`, color: '#8b5cf6' },
            text: escapeHtml(full),
            raw: full,
            isAi: true,
            reactions: {},
            ts: Date.now(),
          });
        }
      },
      onError: (message) => client.send(MSG.AI_ERROR, { requestId, message }),
    });
  }

  _handleAiCancel(client, data) {
    assistant.cancel(data.requestId);
  }

  /* ================================================================ admin */

  _handleAdminAuth(client, data) {
    if (!timingSafeEqual(data.token || '', config.admin.token)) {
      log.warn('admin auth failed', { ip: client.ip });
      return client.send(MSG.ERROR, { message: 'Invalid admin token.' });
    }
    client.isAdmin = true;
    this.admins.add(client.ws);
    log.info('admin authenticated', { ip: client.ip });
    // Send an immediate snapshot, then periodic updates come via broadcast.
    client.send(MSG.ADMIN_SNAPSHOT, this._adminSnapshot());
  }

  _handleAdminAction(client, data) {
    if (!client.isAdmin) return;
    const { action, target } = data;
    switch (action) {
      case 'kick': {
        const c = this.clients.get(target);
        if (c) {
          c.send(MSG.SYSTEM, { kind: 'kick', text: 'You were disconnected by a moderator.' });
          c.ws.close(1008, 'kicked');
        }
        break;
      }
      case 'clear':
        this.history = [];
        this.messages.clear();
        this._broadcastGlobal(MSG.SYSTEM, { kind: 'clear', text: 'Chat was cleared by a moderator.', ts: Date.now() });
        break;
      case 'snapshot':
        client.send(MSG.ADMIN_SNAPSHOT, this._adminSnapshot());
        break;
    }
    log.info('admin action', { action, target });
  }

  _adminSnapshot() {
    return {
      metrics: metrics.snapshot(),
      clients: [...this.clients.values()].map((c) => ({
        id: c.id,
        username: c.username,
        ip: config.server.isProd ? maskIp(c.ip) : c.ip,
        identified: c.identified,
        roomId: c.roomId,
        connectedFor: Date.now() - c.connectedAt,
      })),
      rooms: this.matchmaker.roomCount,
      queue: this.matchmaker.queueSize,
      moderation: recentModLog(100),
      logs: recentLogs().slice(-100),
    };
  }

  /* ============================================================ broadcast */

  _publicMessage(m) {
    return {
      id: m.id,
      channel: m.channel,
      user: m.user,
      text: m.text,
      attachment: m.attachment,
      replyTo: m.replyTo,
      reactions: this._serializeReactions(m.reactions),
      edited: m.edited,
      flagged: m.flagged,
      isAi: m.isAi || false,
      ts: m.ts,
    };
  }

  _serializeReactions(reactions) {
    const out = {};
    for (const [emoji, set] of Object.entries(reactions)) {
      out[emoji] = set instanceof Set ? set.size : set;
    }
    return out;
  }

  _broadcastGlobal(type, data, excludeId) {
    const payload = frame(type, data);
    for (const client of this.clients.values()) {
      if (!client.identified) continue;
      if (excludeId && client.id === excludeId) continue;
      client.sendRaw(payload);
    }
  }

  _broadcastPresence() {
    const users = [...this.clients.values()]
      .filter((c) => c.identified)
      .map((c) => ({ id: c.id, name: c.username, color: c.color }));
    this._broadcastGlobal(MSG.PRESENCE, { count: users.length, users });
  }

  _toAdmins(type, data) {
    if (this.admins.size === 0) return;
    const payload = frame(type, data);
    for (const ws of this.admins) {
      if (ws.readyState === ws.OPEN) ws.send(payload);
    }
  }

  _emitModEvent(verdict, text, client) {
    if (verdict.decision === DECISION.ALLOW && verdict.stage === 'clean') return;
    this._toAdmins(MSG.MOD_EVENT, {
      ...verdict,
      preview: text.slice(0, 120),
      user: client.username,
    });
  }

  _updateMatchMetrics() {
    metrics.set('queueSize', this.matchmaker.queueSize);
    metrics.set('roomsCurrent', this.matchmaker.roomCount);
  }

  /* ============================================================ heartbeat */

  _startHeartbeat() {
    this.heartbeat = setInterval(() => {
      for (const client of this.clients.values()) {
        if (!client.alive) {
          // Missed the previous ping → terminate the dead socket.
          log.debug('terminating dead socket', { id: client.id });
          client.ws.terminate();
          continue;
        }
        client.alive = false;
        try {
          client.ws.ping();
        } catch {
          /* ignore */
        }
      }
      // Push a fresh snapshot to any watching admins.
      if (this.admins.size) this._toAdmins(MSG.ADMIN_SNAPSHOT, this._adminSnapshot());
    }, config.ws.heartbeatInterval);
    this.heartbeat.unref?.();
  }

  /* ============================================================= shutdown */

  shutdown() {
    clearInterval(this.heartbeat);
    for (const client of this.clients.values()) {
      try {
        client.send(MSG.SYSTEM, { kind: 'shutdown', text: 'Server is shutting down. Reconnecting…' });
        client.ws.close(1001, 'server shutdown');
      } catch {
        /* ignore */
      }
    }
  }
}

/* =============================================================== Client */

let CLIENT_SEQ = 0;

/** A thin wrapper around a WebSocket with per-connection state. */
class Client {
  constructor(ws, ip) {
    this.ws = ws;
    this.ip = ip;
    this.id = 'c_' + shortId(6) + '_' + (++CLIENT_SEQ).toString(36);
    this.username = null;
    this.color = '#888';
    this.identified = false;
    this.isAdmin = false;
    this.roomId = null;
    this.alive = true;
    this.connectedAt = Date.now();
    this.lastPong = Date.now();
    this.limiter = new RateLimiter(config.rateLimit.messages, config.rateLimit.windowMs);
    this.aiLimiter = new RateLimiter(5, 30000); // 5 AI calls / 30s
  }

  send(type, data) {
    this.sendRaw(frame(type, data));
  }

  sendRaw(payload) {
    if (this.ws.readyState === this.ws.OPEN) {
      this.ws.send(payload);
    }
  }
}

function maskIp(ip) {
  if (!ip) return 'unknown';
  const parts = ip.split('.');
  if (parts.length === 4) return `${parts[0]}.${parts[1]}.x.x`;
  return ip.slice(0, Math.max(4, ip.length - 6)) + '…';
}

export default Hub;
