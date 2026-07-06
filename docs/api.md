# API Reference

Nexus is **WebSocket-first**. Almost everything happens over one socket at `ws(s)://<host>/ws`. A small set of HTTP endpoints exists for health/config.

## Wire format

Every frame is JSON:

```jsonc
{ "t": "<type>", "d": { /* payload */ }, "id": "<optional correlation id>" }
```

- `t` — message type (see tables below). Defined once in [`server/protocol.js`](../server/protocol.js).
- `d` — payload object.
- `id` — optional correlation id (used by AI requests).

## HTTP endpoints

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/` | The chat app (SPA shell). |
| `GET` | `/admin` | Admin dashboard. |
| `GET` | `/api/health` | `{ status, uptimeMs, connections, messages, time }` |
| `GET` | `/api/config` | Public client config (feature flags, AI model name…). |
| `GET` | `/api/ai/health` | `{ enabled, reachable, status, url }` — probes llama.cpp. |
| `GET` | `/uploads/:file` | Serves an uploaded file. |

## Connection lifecycle

| Type | Dir | Payload | Notes |
| --- | --- | --- | --- |
| `hello` | S→C | `{ id, server:{…capabilities} }` | Sent on connect. |
| `identify` | C→S | `{ username }` | Choose a name; triggers `ready`. |
| `ready` | S→C | `{ id, username, color, onlineCount }` | Identity accepted. |
| `ping` / `pong` | ⇄ | `{ t }` | Heartbeat + latency probe. |
| `error` | S→C | `{ message }` | Recoverable error. |

## Global chat

| Type | Dir | Payload |
| --- | --- | --- |
| `chat` | C→S / S→C | C: `{ text, replyTo?, attachment? }` · S: full message object |
| `history` | S→C | `{ messages: [...] }` (recent backlog) |
| `system` | S→C | `{ kind, text, ts }` |
| `presence` | S→C | `{ count, users:[{id,name,color}] }` |
| `typing` | ⇄ | `{ active }` (C→S) · `{ id, username, active }` (S→C) |
| `edit` | ⇄ | `{ id, text }` |
| `delete` | ⇄ | `{ id }` |
| `react` | ⇄ | `{ id, emoji }` → S broadcasts `{ id, reactions }` |
| `mod:blocked` | S→C | `{ reason, category }` — your message was blocked |

**Message object** (broadcast on `chat`):
```jsonc
{
  "id": "m_xxx", "channel": "global",
  "user": { "id": "c_xxx", "name": "Alice", "color": "hsl(...)" },
  "text": "escaped &amp; safe html-text",
  "attachment": null,
  "replyTo": null,
  "reactions": { "👍": 3 },
  "edited": false, "flagged": false, "isAi": false,
  "ts": 1700000000000
}
```

## Rooms (matchmaking)

| Type | Dir | Payload |
| --- | --- | --- |
| `room:find` | C→S | `{}` — enter the queue |
| `room:cancel` | C→S | `{}` — leave the queue |
| `room:skip` | C→S | `{}` — skip partner, re-queue |
| `room:waiting` | S→C | `{ queue }` |
| `room:matched` | S→C | `{ roomId, partner:{name,color} }` |
| `room:msg` | ⇄ | C: `{ text, attachment? }` · S: `{ id, text, from:"self"\|"partner", attachment, ts }` |
| `room:typing` | ⇄ | `{ active }` |
| `room:left` | S→C | `{ disconnected }` |

## Uploads (chunked)

| Type | Dir | Payload |
| --- | --- | --- |
| `upload:start` | C→S | `{ name, mime, size }` |
| `upload:chunk` | C→S | `{ id, data }` (base64) |
| `upload:progress` | S→C | `{ id, progress }` (0..1) |
| `upload:done` | ⇄ | C: `{ id }` · S: `{ id, file:{url,name,mime,size,kind} }` |
| `upload:error` | S→C | `{ id?, message }` |

## AI assistant

| Type | Dir | Payload |
| --- | --- | --- |
| `ai:ask` | C→S | `{ requestId, prompt, channel:"ai"\|"global" }` |
| `ai:start` | S→C | `{ requestId, channel }` |
| `ai:token` | S→C | `{ requestId, delta }` — one streamed chunk |
| `ai:done` | S→C | `{ requestId, full }` |
| `ai:cancel` | C→S | `{ requestId }` |
| `ai:error` | S→C | `{ requestId?, message }` |

## Moderation & admin

| Type | Dir | Payload |
| --- | --- | --- |
| `mod:event` | S→admin | `{ decision, category, confidence, reason, preview, user, ts }` |
| `admin:auth` | C→S | `{ token }` |
| `admin:snapshot` | S→admin | `{ metrics, clients, rooms, queue, moderation, logs }` |
| `admin:log` | S→admin | a log entry `{ level, scope, message, time }` |
| `admin:action` | C→S | `{ action:"kick"\|"clear"\|"snapshot", target? }` |

## Example: minimal client

```js
const ws = new WebSocket('ws://localhost:4003/ws');
const send = (t, d = {}) => ws.send(JSON.stringify({ t, d }));

ws.onmessage = ({ data }) => {
  const { t, d } = JSON.parse(data);
  if (t === 'hello')  send('identify', { username: 'Alice' });
  if (t === 'ready')  send('chat', { text: 'Hello, world!' });
  if (t === 'chat')   console.log(`${d.user.name}: ${d.text}`);
};
```
