# WebSockets — from TCP up

A practical, from-first-principles guide to the transport that powers Nexus.

## Why not just HTTP?

Classic HTTP is **half-duplex request/response**: the client asks, the server answers, the connection (logically) resets. For a chat app that means the server has no way to *push* a new message to you — it can only respond to something you asked for. Historically people faked real-time with:

| Technique | How it works | Problem |
| --- | --- | --- |
| **Short polling** | Client re-requests every N seconds | Wasteful; latency = poll interval |
| **Long polling** | Server holds the request open until it has data | Ties up connections; complex |
| **Server-Sent Events (SSE)** | A one-way server→client stream over HTTP | Can't send *from* the client on the same channel |
| **WebSocket** | One persistent, full-duplex TCP connection | ✅ the right tool |

## The upgrade handshake

A WebSocket starts life as an ordinary HTTP request and is then "upgraded":

```
Client → Server                          Server → Client
GET /ws HTTP/1.1                          HTTP/1.1 101 Switching Protocols
Host: example.com                         Upgrade: websocket
Upgrade: websocket                        Connection: Upgrade
Connection: Upgrade                       Sec-WebSocket-Accept: <hashed key>
Sec-WebSocket-Key: <random base64>
Sec-WebSocket-Version: 13
```

Once the server replies `101`, the underlying **TCP** socket is no longer speaking HTTP — it's a bidirectional WebSocket. In Nexus this happens in [`server/index.js`](../server/index.js) inside the `server.on('upgrade', …)` handler, where we **also validate the `Origin` header** before accepting (anti-CSWSH).

```js
server.on('upgrade', (req, socket, head) => {
  if (pathname !== '/ws') return socket.destroy();
  if (!originAllowed(req.headers.origin)) { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});
```

## Frames

After the handshake, data travels as **frames** — small binary envelopes with an opcode (text, binary, ping, pong, close), a length, and (from the client) a masking key. You never hand-build frames; the `ws` library does it. Your job is the *payload*.

Nexus payloads are deliberately tiny JSON objects:

```json
{ "t": "chat", "d": { "text": "hello" } }
```

Short keys (`t`/`d`) shave bytes off **every** frame — meaningful at thousands of messages/second.

## Ping / Pong (liveness)

TCP can silently die (laptop sleeps, Wi-Fi drops) without a clean close. WebSocket defines **ping/pong control frames** to detect this. Nexus pings every client on an interval and terminates any socket that didn't pong since the last round:

```js
// server/hub.js — _startHeartbeat()
if (!client.alive) { client.ws.terminate(); continue; }
client.alive = false;
client.ws.ping();
```

The browser also runs an *application-level* ping to **measure latency** (shown in the top bar) — see [`client/js/ws.js`](../client/js/ws.js).

## Reconnection

Networks blip. The client wraps the socket with **exponential backoff + jitter** so a server restart doesn't leave users stranded:

```
attempt 1 → ~0.5s   attempt 3 → ~2s   attempt 5+ → capped 12s (+ jitter)
```

On reconnect, the client re-sends `identify` automatically, so the user seamlessly rejoins with the same username.

## Clean disconnect & cleanup

When a socket closes, the hub removes **all** state tied to it — presence, matchmaking room, in-flight uploads, and AI conversation memory — preventing leaks:

```js
// server/hub.js — _onClose()
this.matchmaker.disconnect(client.id);
uploads.abortByClient(client.id);
assistant.forget(client.id);
```

## Broadcasting

"Broadcast" = iterate connected clients and `send` to each. Nexus serialises the frame **once** and reuses the string for every recipient:

```js
_broadcastGlobal(type, data, excludeId) {
  const payload = frame(type, data);          // stringify once
  for (const client of this.clients.values()) client.sendRaw(payload);
}
```

## Scaling beyond one process

A single Node process handles a lot of sockets, but to run **multiple instances** you need to share state across them. The standard pattern:

```
        ┌─ Node A ─┐        ┌─ Redis pub/sub ─┐        ┌─ Node B ─┐
client ─┤ sockets  ├──publish──►  channel  ◄──subscribe──┤ sockets │─ client
        └──────────┘        └─────────────────┘        └──────────┘
```

Each instance publishes broadcasts to Redis and subscribes to fan them back out to its local sockets. Presence and matchmaking move into the shared store. This is on the [roadmap](../README.md#-roadmap).

## Further reading
- [RFC 6455 — The WebSocket Protocol](https://datatracker.ietf.org/doc/html/rfc6455)
- [MDN — WebSockets API](https://developer.mozilla.org/docs/Web/API/WebSockets_API)
