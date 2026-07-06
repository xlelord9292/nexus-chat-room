/**
 * protocol.js
 * ---------------------------------------------------------------------------
 * The single source of truth for the WebSocket message protocol.
 *
 * Every frame exchanged between client and server is JSON of the shape:
 *   { "t": "<type>", "d": { ...payload }, "id"?: "<correlation-id>" }
 *
 * `t` (type) is one of the constants below. Keeping the wire keys short
 * ("t"/"d") shaves bytes off every single frame at scale without hurting
 * readability in code, where we use the descriptive constant names.
 *
 * This file is mirrored on the client in `client/js/protocol.js`. Keep them
 * in sync — the constants must match exactly.
 * ---------------------------------------------------------------------------
 */

export const MSG = Object.freeze({
  // ---- Connection lifecycle ------------------------------------------------
  HELLO: 'hello', // server -> client: welcome + server capabilities
  IDENTIFY: 'identify', // client -> server: set username / preferences
  READY: 'ready', // server -> client: identity accepted
  PING: 'ping', // either direction: heartbeat
  PONG: 'pong', // either direction: heartbeat reply
  ERROR: 'error', // server -> client: recoverable error

  // ---- Global chat ---------------------------------------------------------
  CHAT: 'chat', // bi: a chat message
  SYSTEM: 'system', // server -> client: system notice
  PRESENCE: 'presence', // server -> client: online count / user list
  TYPING: 'typing', // bi: typing indicator
  HISTORY: 'history', // server -> client: recent message backlog

  // ---- Message actions -----------------------------------------------------
  EDIT: 'edit', // bi: edit a message
  DELETE: 'delete', // bi: delete a message
  REACT: 'react', // bi: add/remove a reaction
  READ: 'read', // bi: read receipt

  // ---- Rooms / matchmaking (Omegle-style) ---------------------------------
  ROOM_FIND: 'room:find', // client -> server: enter matchmaking queue
  ROOM_CANCEL: 'room:cancel', // client -> server: leave the queue
  ROOM_SKIP: 'room:skip', // client -> server: skip current partner
  ROOM_MATCHED: 'room:matched', // server -> client: matched with a partner
  ROOM_WAITING: 'room:waiting', // server -> client: searching...
  ROOM_MSG: 'room:msg', // bi: 1:1 room message
  ROOM_TYPING: 'room:typing', // bi: 1:1 typing indicator
  ROOM_LEFT: 'room:left', // server -> client: partner disconnected

  // ---- File uploads --------------------------------------------------------
  UPLOAD_START: 'upload:start', // client -> server: begin an upload
  UPLOAD_CHUNK: 'upload:chunk', // client -> server: a base64 chunk
  UPLOAD_PROGRESS: 'upload:progress', // server -> client: progress %
  UPLOAD_DONE: 'upload:done', // server -> client: finished + url
  UPLOAD_ERROR: 'upload:error', // server -> client: failed

  // ---- AI assistant --------------------------------------------------------
  AI_ASK: 'ai:ask', // client -> server: prompt the assistant
  AI_START: 'ai:start', // server -> client: generation started
  AI_TOKEN: 'ai:token', // server -> client: a streamed token
  AI_DONE: 'ai:done', // server -> client: generation complete
  AI_CANCEL: 'ai:cancel', // client -> server: stop generating
  AI_ERROR: 'ai:error', // server -> client: generation failed

  // ---- Moderation ----------------------------------------------------------
  MOD_EVENT: 'mod:event', // server -> client/admin: moderation result
  MOD_BLOCKED: 'mod:blocked', // server -> client: your message was blocked

  // ---- Admin ---------------------------------------------------------------
  ADMIN_AUTH: 'admin:auth', // client -> server: authenticate admin
  ADMIN_SNAPSHOT: 'admin:snapshot', // server -> admin: full metrics snapshot
  ADMIN_STREAM: 'admin:stream', // server -> admin: live event
  ADMIN_LOG: 'admin:log', // server -> admin: log line
  ADMIN_ACTION: 'admin:action', // client -> server: kick/ban/clear etc.
});

/** Chat channels. */
export const CHANNEL = Object.freeze({
  GLOBAL: 'global',
  ROOM: 'room',
  AI: 'ai',
});

/** Moderation decisions. */
export const DECISION = Object.freeze({
  ALLOW: 'allow',
  WARN: 'warn',
  BLOCK: 'block',
});

/** Moderation categories the AI classifies content into. */
export const CATEGORIES = Object.freeze([
  'safe',
  'spam',
  'scam',
  'harassment',
  'hate_speech',
  'sexual_content',
  'nsfw',
  'graphic_violence',
  'self_harm',
  'illegal_activity',
  'malware',
  'phishing',
  'personal_information',
  'child_safety',
  'other',
]);

/** Helper to build a wire frame. */
export function frame(type, data = {}, id) {
  const f = { t: type, d: data };
  if (id) f.id = id;
  return JSON.stringify(f);
}
