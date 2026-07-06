/**
 * protocol.js (client)
 * ---------------------------------------------------------------------------
 * Mirror of `server/protocol.js`. The wire format is:
 *   { t: "<type>", d: { ...payload }, id?: "<correlation-id>" }
 * Keep this in exact sync with the server copy.
 * ---------------------------------------------------------------------------
 */

export const MSG = Object.freeze({
  HELLO: 'hello',
  IDENTIFY: 'identify',
  READY: 'ready',
  PING: 'ping',
  PONG: 'pong',
  ERROR: 'error',

  CHAT: 'chat',
  SYSTEM: 'system',
  PRESENCE: 'presence',
  TYPING: 'typing',
  HISTORY: 'history',

  EDIT: 'edit',
  DELETE: 'delete',
  REACT: 'react',
  READ: 'read',

  ROOM_FIND: 'room:find',
  ROOM_CANCEL: 'room:cancel',
  ROOM_SKIP: 'room:skip',
  ROOM_MATCHED: 'room:matched',
  ROOM_WAITING: 'room:waiting',
  ROOM_MSG: 'room:msg',
  ROOM_TYPING: 'room:typing',
  ROOM_LEFT: 'room:left',

  UPLOAD_START: 'upload:start',
  UPLOAD_CHUNK: 'upload:chunk',
  UPLOAD_PROGRESS: 'upload:progress',
  UPLOAD_DONE: 'upload:done',
  UPLOAD_ERROR: 'upload:error',

  AI_ASK: 'ai:ask',
  AI_START: 'ai:start',
  AI_TOKEN: 'ai:token',
  AI_DONE: 'ai:done',
  AI_CANCEL: 'ai:cancel',
  AI_ERROR: 'ai:error',

  MOD_EVENT: 'mod:event',
  MOD_BLOCKED: 'mod:blocked',

  ADMIN_AUTH: 'admin:auth',
  ADMIN_SNAPSHOT: 'admin:snapshot',
  ADMIN_STREAM: 'admin:stream',
  ADMIN_LOG: 'admin:log',
  ADMIN_ACTION: 'admin:action',
});

export const CHANNEL = Object.freeze({ GLOBAL: 'global', ROOM: 'room', AI: 'ai' });
