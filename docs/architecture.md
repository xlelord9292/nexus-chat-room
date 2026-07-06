# Architecture

Nexus is a single Node.js process serving a static, framework-free frontend and a WebSocket hub. This document explains how the pieces fit together.

## High-level

```
Browser (ES modules)  ──ws://…/ws──►  Node process :4003  ──HTTP──►  llama.cpp (optional)
   controllers                          Express + ws + Hub
```

- **One socket for everything.** Chat, rooms, uploads, AI, moderation events, and the admin feed all multiplex over the same connection.
- **Transport-agnostic engine modules.** `Matchmaker`, `moderation`, `assistant`, `uploads`, and `metrics` know nothing about sockets — the `Hub` wires them to clients. This makes them unit-testable and reusable.
- **A single source of truth for the protocol** ([`server/protocol.js`](../server/protocol.js)), mirrored on the client.

## Backend modules

| Module | Responsibility |
| --- | --- |
| [`index.js`](../server/index.js) | Boots Express + `ws`, validates upgrade origin, serves client/uploads/assets, health & config endpoints, graceful shutdown. |
| [`config.js`](../server/config.js) | Loads `.env` (zero-dep parser) into one frozen, typed config object. Nothing else reads `process.env`. |
| [`protocol.js`](../server/protocol.js) | All message-type constants + helpers. |
| [`hub.js`](../server/hub.js) | The router. Owns the `Client` map, dispatches every inbound message, broadcasts, presence, heartbeat, admin. |
| [`matchmaking.js`](../server/matchmaking.js) | `EventEmitter`-based 1:1 pairing with a FIFO queue and skip cool-down. |
| [`moderation.js`](../server/moderation.js) | Modular pipeline (heuristics → AI → vision) producing a verdict; local log. |
| [`assistant.js`](../server/assistant.js) | Streaming AI with per-client memory and cancellation. |
| [`llama.js`](../server/llama.js) | HTTP client for llama.cpp / OpenAI-compatible endpoints (chat, chatStream, health). |
| [`uploads.js`](../server/uploads.js) | Chunked base64 uploads streamed to disk with incremental size enforcement. |
| [`metrics.js`](../server/metrics.js) | O(1) counters + snapshot for the admin dashboard. |
| [`logger.js`](../server/logger.js) | Structured logger with a ring buffer + live subscription (admin). |
| [`utils.js`](../server/utils.js) | IDs, HTML escaping, username normalisation, token-bucket rate limiter, timing-safe compare, etc. |

## Frontend modules

The client is plain ES modules — no bundler, no framework. [`app.js`](../client/js/app.js) is the orchestrator and exposes a small `app` facade (`toast`, `playSound`, `openLightbox`, `setView`, …) that feature controllers call back into.

| Controller | View |
| --- | --- |
| [`chat.js`](../client/js/chat.js) | Global chat: list, composer, typing, reactions, replies, edits. |
| [`rooms.js`](../client/js/rooms.js) | Matchmaking: lobby → searching → active states. |
| [`ai.js`](../client/js/ai.js) | Streaming assistant with live Markdown + Stop/Regenerate. |
| [`commands.js`](../client/js/commands.js) | Slash-command palette + execution. |
| [`settings.js`](../client/js/settings.js) | Settings drawer bound to a persistent store. |

Supporting: [`ws.js`](../client/js/ws.js) (resilient socket), [`uploads.js`](../client/js/uploads.js), [`render.js`](../client/js/render.js), [`emoji.js`](../client/js/emoji.js), [`lightbox.js`](../client/js/lightbox.js), [`particles.js`](../client/js/particles.js), [`store.js`](../client/js/store.js), [`ui.js`](../client/js/ui.js).

## Data flow: a chat message

```
1. User types → chat.js submit()            → ws.send('chat', {text})
2. hub._handleChat()  → rate-limit check
3.                    → moderation.moderate({text})  → (optional) llama.cpp
4.   decision=block   → sender gets 'mod:blocked'   → STOP
5.   decision=allow   → build message, store, push to history ring
6.                    → _broadcastGlobal('chat', msg)  → every client
7. chat.js addMessage() renders (escaped text + linkify), auto-scroll if pinned
```

## Data flow: matchmaking

```
room:find ─► Matchmaker.find()
              ├─ compatible peer waiting? → emit 'match'  → both get room:matched
              └─ else                     → emit 'waiting'→ requester gets room:waiting
room:skip  ─► unmatch both, remember pair (cool-down), re-queue skipper
disconnect ─► clean up queue + active room, notify partner
```

## State & memory

All state is in-memory and **bounded** by ring buffers (history, logs, moderation log) so memory can't grow without limit. On disconnect every per-client resource is released. There is no database by design — see the [FAQ](faq.md) and [roadmap](../README.md#-roadmap) for persistence/scaling options.

## Why no framework / build step?

- **Zero install friction** — clone and run; no toolchain, no `node_modules` for the client.
- **Longevity** — native ES modules won't bit-rot the way a bundler config might.
- **Teaching value** — the code shows *how* things work (Markdown, particles, reconnect) rather than importing a black box.
