<div align="center">

<img src="assets/images/banner.svg" alt="Nexus — Chat Room With WebSocket" width="100%" />

# Nexus — Chat Room With WebSocket

**A modern, real-time chat & communication platform built on raw WebSockets.**
Global chat · Omegle-style random matchmaking · optional 100% local AI (assistant + moderation) via [llama.cpp](https://github.com/ggml-org/llama.cpp).

<p>
  <img alt="Node" src="https://img.shields.io/badge/Node.js-%E2%89%A518-339933?logo=node.js&logoColor=white" />
  <img alt="WebSocket" src="https://img.shields.io/badge/Transport-WebSocket-8b5cf6?logo=socketdotio&logoColor=white" />
  <img alt="Express" src="https://img.shields.io/badge/Server-Express-000000?logo=express&logoColor=white" />
  <img alt="ws" src="https://img.shields.io/badge/ws-8.x-06b6d4" />
  <img alt="No build step" src="https://img.shields.io/badge/Frontend-Vanilla%20JS-f7df1e?logo=javascript&logoColor=black" />
  <img alt="License" src="https://img.shields.io/badge/License-MIT-22c55e" />
  <img alt="PRs welcome" src="https://img.shields.io/badge/PRs-welcome-ec4899" />
</p>

<p>
  <img alt="Dependencies" src="https://img.shields.io/badge/runtime%20deps-just%202-6366f1" />
  <img alt="Port" src="https://img.shields.io/badge/port-4003-eab308" />
  <img alt="AI" src="https://img.shields.io/badge/AI-optional%20%C2%B7%20self--hosted-ec4899" />
  <img alt="Privacy" src="https://img.shields.io/badge/privacy-your%20data%20stays%20local-22c55e" />
</p>

[**Quick Start**](#-quick-start) · [**Features**](#-features) · [**AI & llama.cpp**](#-ai--llamacpp) · [**Architecture**](#-architecture) · [**Docs**](#-documentation) · [**FAQ**](#-faq)

</div>

---

## 📖 Table of Contents

- [Why Nexus?](#-why-nexus)
- [Features](#-features)
- [Screenshots](#-screenshots)
- [Quick Start](#-quick-start)
- [Configuration](#-configuration)
- [The Two Chat Modes](#-the-two-chat-modes)
- [AI & llama.cpp](#-ai--llamacpp)
- [AI Moderation](#-ai-moderation)
- [Slash Commands](#-slash-commands)
- [Admin Dashboard](#-admin-dashboard)
- [Architecture](#-architecture)
- [What *is* a WebSocket?](#-what-is-a-websocket)
- [Project Structure](#-project-structure)
- [Performance](#-performance)
- [Security](#-security)
- [Deployment](#-deployment)
- [Documentation](#-documentation)
- [Browser Support](#-browser-support)
- [FAQ](#-faq)
- [Troubleshooting](#-troubleshooting)
- [Roadmap](#-roadmap)
- [Contributing](#-contributing)
- [License](#-license)

---

## 💡 Why Nexus?

Most "WebSocket chat" repos are a 50-line toy. **Nexus is a complete platform** you can actually ship:

- **Two real modes** — a broadcast **Global Chat** *and* **1-on-1 random matchmaking** (think Omegle/Emerald, but modern, secure, and open source).
- **Everything real-time** — messages, typing, presence, matchmaking, uploads, AI streaming, and moderation events all travel over a single WebSocket. Almost zero HTTP after page load.
- **Optional local AI** — plug in a [llama.cpp](https://github.com/ggml-org/llama.cpp) server for a **streaming AI assistant** and **AI content moderation**. No cloud, no API keys, no data leaving your machine. Turn it off and everything still works.
- **Genuinely nice UI** — glassmorphism, animated gradients, particle background, dark/light themes, an image lightbox, an emoji picker, slash-command autocomplete, toasts, and sound — all with **no frontend framework and no build step**.
- **Tiny footprint** — the entire runtime is **two dependencies**: `express` and `ws`. Everything else (config loader, logger, rate limiter, Markdown renderer, particle engine…) is hand-written and commented.
- **Production-minded** — heartbeats, reconnect with backoff, graceful shutdown, per-IP connection caps, token-bucket rate limiting, origin validation, HTML sanitisation, and a live **admin dashboard**.

> **TL;DR** — clone, `npm install`, `npm start`, open `http://localhost:4003`. That's it.

---

## ✨ Features

<table>
<tr>
<td width="33%" valign="top">

**💬 Messaging**
- Live global chat, zero refresh
- 1-on-1 random rooms (matchmaking)
- Typing indicators
- Online presence + user list
- Message reply, edit, delete
- Emoji reactions
- Read receipts (optional)
- Message history backlog
- System / join / leave notices
- Auto-scroll with "new messages" pin

</td>
<td width="33%" valign="top">

**🎨 Experience**
- Glassmorphism + animated gradients
- Particle constellation background
- Dark **and** light themes
- Loading screen + onboarding
- Toast notifications
- Emoji picker + `:shortcodes:`
- Slash-command palette
- Image lightbox (zoom/pan/download)
- Sound effects (WebAudio, no files)
- Fully responsive (mobile → desktop)

</td>
<td width="33%" valign="top">

**⚙️ Engineering**
- Ping/pong heartbeat + liveness
- Auto-reconnect w/ exp. backoff
- Graceful shutdown
- Per-IP + global connection caps
- Token-bucket rate limiting
- Origin validation (anti-CSWSH)
- HTML sanitisation (anti-XSS)
- Chunked file uploads w/ progress
- Live admin dashboard
- Two runtime deps total

</td>
</tr>
</table>

**🤖 AI (optional, self-hosted)** — streaming assistant, `/ai` slash command, and a modular moderation pipeline that classifies content into 15 safety categories. Vision moderation supported for multimodal models.

**📎 File support** — images, GIFs, video, audio, PDFs, ZIPs, code, text, JSON, Markdown, and any generic attachment — with inline previews, players, and a beautiful file card for the rest.

---

## 📸 Screenshots

> The UI ships ready-to-run — launch it locally to see the animated background, streaming AI, and matchmaking radar in motion. Drop your own captures into `docs/` and reference them here:

```
docs/screenshot-global.png    docs/screenshot-rooms.png
docs/screenshot-ai.png        docs/screenshot-admin.png
```

<div align="center">
<img src="assets/images/architecture.svg" alt="Architecture" width="80%" />
</div>

---

## 🚀 Quick Start

### Prerequisites
- **Node.js ≥ 18** (uses native `fetch`, ES modules, `crypto.randomUUID`).

### Install & run

```bash
# 1. Clone
git clone https://github.com/xlelord9292/Chat-Room-With-Websocket.git
cd Chat-Room-With-Websocket

# 2. Install the two dependencies
npm install

# 3. (optional) create a .env — the app works fine without one
cp .env.example .env

# 4. Start the server
npm start
```

Now open **<http://localhost:4003>** in two browser tabs and start chatting. 🎉

```
  ╔══════════════════════════════════════════════════════╗
  ║   Chat Room With WebSocket  ·  real-time platform     ║
  ╚══════════════════════════════════════════════════════╝
  ▶ App            http://localhost:4003
  ▶ WebSocket      ws://localhost:4003/ws
  ▶ Admin          http://localhost:4003/admin
  ▶ Environment    development
  ▶ AI assistant   disabled
  ▶ AI moderation  disabled
  ▶ Uploads        enabled (25 MB max)
```

> **Dev mode** with auto-restart: `npm run dev` (uses Node's built-in `--watch`).

---

## 🔧 Configuration

Everything is configured through environment variables (see [`.env.example`](.env.example) for the fully-commented list). **All values have sensible defaults**, so an empty `.env` — or no `.env` at all — just works.

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `4003` | HTTP + WebSocket port (shared). |
| `HOST` | `0.0.0.0` | Bind address. |
| `ALLOWED_ORIGINS` | `*` | Comma-separated allow-list for WS origins. |
| `HEARTBEAT_INTERVAL` | `30000` | ms between ping/pong liveness checks. |
| `MAX_CONNECTIONS_PER_IP` | `20` | Per-IP connection cap (`0` = unlimited). |
| `MAX_MESSAGE_LENGTH` | `4000` | Max chars per message. |
| `RATE_LIMIT_MESSAGES` / `RATE_LIMIT_WINDOW` | `15` / `10000` | Token-bucket: N messages per window (ms). |
| `UPLOADS_ENABLED` | `true` | Toggle attachments. |
| `MAX_UPLOAD_MB` | `25` | Max upload size. |
| `AI_ASSISTANT` | `false` | Enable the streaming AI assistant. |
| `AI_MODERATION` | `false` | Enable AI content moderation. |
| `LLAMA_CPP_URL` | `http://127.0.0.1:8080` | llama.cpp / OpenAI-compatible endpoint. |
| `MODEL_NAME` | `gpt-oss-20b` | Model label sent in requests. |
| `MODEL_PROVIDER` | `llamacpp` | `llamacpp` or `openai`-compatible. |
| `AI_TEMPERATURE` / `AI_MAX_TOKENS` | `0.7` / `1024` | Generation params. |
| `VISION_MODEL_URL` | *(empty)* | Optional multimodal endpoint for image moderation. |
| `MODERATION_THRESHOLD` | `0.6` | Confidence required to enforce a block. |
| `MODERATION_FAILURE_MODE` | `allow` | `allow` (fail-open) or `block` (fail-closed). |
| `ADMIN_TOKEN` | `change-me-please` | Password for `/admin`. **Change it.** |

---

## 🎭 The Two Chat Modes

### 1 · Global Chat
Everyone joins one shared room. Unlimited users, live message stream, live presence & typing, reactions, replies, edits/deletes, and — if enabled — global AI moderation on every message. New joiners receive a short history backlog for context.

### 2 · Random Rooms (matchmaking)
One-click **"Find Someone"** drops you into a FIFO matchmaking queue. The [`Matchmaker`](server/matchmaking.js) pairs you 1-on-1 with the first compatible stranger:

- **Skip** any time → instantly re-queued for someone new (with an 8s cool-down so you don't re-pair the same person).
- **Searching…** radar animation while queued.
- **Graceful disconnects** — if your partner leaves, you're told and auto-requeued.
- Typing indicators, attachments, and connection status, all 1-on-1.

```
 Alice ──find──►  ┌───────────────┐
                  │  Match Queue  │   Bob already waiting?
 Bob   ──find──►  └──────┬────────┘   → pair instantly into room r_xxxx
                         │
                   ┌─────▼─────┐   skip / disconnect
                   │  Room 1:1 │ ─────────────────► back to queue
                   └───────────┘
```

---

## 🧠 AI & llama.cpp

Nexus can talk to a **local [llama.cpp](https://github.com/ggml-org/llama.cpp) HTTP server** (or any OpenAI-compatible endpoint — Ollama, LM Studio, vLLM, even the OpenAI API). It's used for two independent, individually-toggleable features:

1. **AI Assistant** — a dedicated chat tab + the `/ai <prompt>` slash command. Responses **stream token-by-token** over the WebSocket.
2. **AI Moderation** — every message/username/upload is classified before it's shown.

**Both are OFF by default.** With `AI_ASSISTANT=false` and `AI_MODERATION=false`, the app is a fully-featured chat platform with zero AI dependencies.

### Why run AI locally?
- 🔒 **Privacy** — messages never leave your server. No third party sees user content.
- 💸 **Free** — no per-token billing.
- 🎛️ **Control** — pick any GGUF model, tune the prompts, own the moderation policy.
- 🌐 **Offline** — works air-gapped.

<details>
<summary><b>📦 Install llama.cpp & download a model (click to expand)</b></summary>

```bash
# 1. Build llama.cpp (see its README for your platform / GPU flags)
git clone https://github.com/ggml-org/llama.cpp
cd llama.cpp
cmake -B build            # add -DGGML_CUDA=ON for NVIDIA GPUs
cmake --build build --config Release -j

# 2. Download a GGUF model from Hugging Face, e.g. a small instruct model:
#    (any chat/instruct GGUF works — pick one that fits your RAM/VRAM)
huggingface-cli download ggml-org/gpt-oss-20b-GGUF gpt-oss-20b-mxfp4.gguf --local-dir ./models

# 3. Start the OpenAI-compatible HTTP server on port 8080
./build/bin/llama-server -m ./models/gpt-oss-20b-mxfp4.gguf -c 8192 --port 8080

# GPU offload example (NVIDIA): add  -ngl 999  to put all layers on the GPU.
```

> The example path from the spec — `/data/hf-cache/hub/models--ggml-org--gpt-oss-20b-GGUF/.../gpt-oss-20b-mxfp4.gguf` — is **never hardcoded**. llama.cpp loads the model; Nexus only needs the **URL**.

</details>

<details>
<summary><b>🔌 Point Nexus at your server & test it (click to expand)</b></summary>

```bash
# In .env
AI_ASSISTANT=true
AI_MODERATION=true
LLAMA_CPP_URL=http://127.0.0.1:8080
MODEL_NAME=gpt-oss-20b

# Test llama.cpp directly (OpenAI-compatible):
curl http://127.0.0.1:8080/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{"model":"gpt-oss-20b","messages":[{"role":"user","content":"say hi"}]}'

# Nexus exposes a live health probe the Settings panel uses:
curl http://localhost:4003/api/ai/health
# → {"enabled":true,"reachable":true,"status":200,"url":"http://127.0.0.1:8080"}
```

If llama.cpp is unreachable, the assistant shows a friendly error and moderation follows `MODERATION_FAILURE_MODE` (`allow` by default) — **the chat never goes down because of the AI.**

</details>

### Recommended models

| Use case | Suggestion | Notes |
| --- | --- | --- |
| Assistant (CPU) | 3B–8B instruct GGUF (Q4_K_M) | Fast, low RAM. |
| Assistant (GPU) | 8B–20B instruct GGUF | Offload with `-ngl`. |
| Moderation | Any small instruct model | Runs at `temperature=0`, ~200 tokens. |
| Image moderation | A **multimodal** GGUF (e.g. a LLaVA-style model) + `VISION_MODEL_URL` | Text-only models auto-disable image AI. |

---

## 🛡️ AI Moderation

<div align="center"><img src="assets/images/moderation-pipeline.svg" alt="Moderation pipeline" width="90%" /></div>

Moderation is a **modular pipeline** ([`server/moderation.js`](server/moderation.js)) — add or remove stages without touching the core:

1. **Heuristics** — instant local checks (flood/repeat, abused TLDs). A safety net, *not* the primary filter.
2. **AI classify** — sends content to your model and asks for a **structured JSON verdict**:
   ```json
   { "category": "harassment", "decision": "block", "confidence": 0.94, "reason": "targeted insult" }
   ```
3. **Vision** *(optional)* — multimodal image scan when `VISION_MODEL_URL` is set.

Every check produces `{ decision, category, confidence, reason, ts }` and is **logged locally** (configurable retention) and streamed to the **admin dashboard**. Categories:

`safe` · `spam` · `scam` · `harassment` · `hate_speech` · `sexual_content` · `nsfw` · `graphic_violence` · `self_harm` · `illegal_activity` · `malware` · `phishing` · `personal_information` · `child_safety` · `other`

**Decisions:** `allow` → shown · `warn` → shown but flagged · `block` → rejected with a reason. Low-confidence blocks downgrade to warnings (except child-safety, which always blocks). Fail-open or fail-closed is your choice.

> ⚠️ AI moderation is a **strong assist, not a legal guarantee.** For public deployments, combine it with human review and follow your jurisdiction's reporting obligations.

---

## ⌨️ Slash Commands

Type `/` in the composer for an autocomplete palette (↑/↓ + Tab).

| Command | Description |
| --- | --- |
| `/help` | List all commands |
| `/ai <prompt>` | Ask the AI — streams the answer into chat for everyone |
| `/clear` | Clear your chat view |
| `/me <action>` | Send an action message |
| `/shrug` `/tableflip` `/unflip` | Append classic ASCII |
| `/giphy <kw>` | GIF stub (wire your own provider) |
| `/ping` | Show your round-trip latency |
| `/online` · `/users` | Presence info |
| `/rooms` | Jump to matchmaking |
| `/time` | Current time |
| `/theme` | Toggle light/dark |
| `/settings` | Open the settings drawer |

---

## 📊 Admin Dashboard

Open **`/admin`** and enter your `ADMIN_TOKEN`. It authenticates over the **same WebSocket** and streams:

- Live users, connections, active rooms, queue size
- Messages/min, blocked count, active AI requests, uploads
- Memory (heap/RSS), uptime, Node version, CPU count
- Connected-client table with **kick** actions
- **Live moderation feed** (decision · category · confidence · preview)
- **Live server logs**
- One-click **Clear Chat**

---

## 🏗️ Architecture

```
                          ┌──────────────────────────── Browser ────────────────────────────┐
                          │  index.html · styles.css · ES modules (no build step)            │
                          │  ┌──────────┐ ┌──────────┐ ┌──────┐ ┌──────────┐ ┌────────────┐  │
                          │  │  Chat    │ │  Rooms   │ │  AI  │ │ Commands │ │  Settings  │  │
                          │  └────┬─────┘ └────┬─────┘ └──┬───┘ └────┬─────┘ └─────┬──────┘  │
                          │       └────────────┴──────────┴──────────┴─────────────┘         │
                          │                        WSClient (reconnect · heartbeat)          │
                          └───────────────────────────────┬─────────────────────────────────┘
                                                           │  ws://…/ws   (single socket)
                          ┌────────────────────────────────▼────────────────────────────────┐
                          │                       Node.js  ·  port 4003                      │
                          │   Express (static · /api · /uploads)   ws.WebSocketServer        │
                          │                          │                                        │
                          │                       ┌──▼───────────── Hub (router) ─────────┐  │
                          │                       │ chat · presence · typing · reactions  │  │
                          │   ┌────────────┐      │ rooms · uploads · ai · admin · mod    │  │
                          │   │ Matchmaker │◄─────┤                                        │  │
                          │   ├────────────┤      │   ┌─────────────┐   ┌──────────────┐  │  │
                          │   │  Uploads   │      └──►│ Moderation  │   │  Assistant   │──┼──┼─► llama.cpp
                          │   ├────────────┤          └─────────────┘   └──────────────┘  │  │   /v1/chat/
                          │   │  Metrics   │                 │  llama.js (HTTP client)     │  │   completions
                          │   └────────────┘                 └─────────────────────────────┘  │
                          └──────────────────────────────────────────────────────────────────┘
```

**Design principles:** one socket for everything · short wire keys (`{t,d}`) to save bytes · transport-agnostic engine modules · O(1) hot paths · fail-safe AI.

See [`docs/architecture.md`](docs/architecture.md) for the full write-up.

---

## 🌐 What *is* a WebSocket?

<div align="center"><img src="assets/images/websocket-flow.svg" alt="WebSocket handshake" width="85%" /></div>

A **WebSocket** is a **persistent, full-duplex TCP connection** between browser and server. Unlike HTTP's request→response, either side can push data at any time with almost no overhead — perfect for chat.

### HTTP vs Polling vs SSE vs WebSocket

| Technique | Direction | Overhead | Latency | Good for |
| --- | --- | --- | --- | --- |
| **HTTP request** | client → server | New connection each time | High | One-off fetches |
| **Short polling** | client → server (repeated) | Very high (constant requests) | Poor | Legacy fallback |
| **Long polling** | client → server (held) | High | Medium | Old real-time hacks |
| **SSE** | server → client only | Low | Good | Server push, no client send |
| **WebSocket** | ⇄ **both** | **Lowest** (one connection) | **Best** | **Real-time chat, games, collab** |

### The lifecycle
1. **Handshake** — client sends an HTTP `GET /ws` with `Upgrade: websocket`; server replies `101 Switching Protocols`.
2. **Upgraded** — the TCP socket is now a bidirectional WebSocket. No more HTTP headers per message.
3. **Frames** — messages travel as lightweight frames (Nexus uses tiny JSON `{t,d}` payloads).
4. **Ping/Pong** — control frames verify the peer is alive; dead sockets are terminated (Nexus does this every 30s).
5. **Close** — either side sends a close frame; Nexus cleans up all associated state (rooms, uploads, AI, presence).

Deep dive: [`docs/websocket.md`](docs/websocket.md).

---

## 📁 Project Structure

```
Chat-Room-With-Websocket/
├── server/                     # Backend (Node.js · ES modules)
│   ├── index.js                # Entrypoint: Express + ws + graceful shutdown
│   ├── config.js               # Env loader → one frozen config object
│   ├── protocol.js             # Wire protocol (message types) — source of truth
│   ├── hub.js                  # The core: routes every WS message
│   ├── matchmaking.js          # Omegle-style 1:1 pairing engine
│   ├── moderation.js           # Modular AI moderation pipeline
│   ├── assistant.js            # Streaming AI assistant (per-client memory)
│   ├── llama.js                # llama.cpp / OpenAI-compatible HTTP client
│   ├── uploads.js              # Chunked file uploads → disk
│   ├── metrics.js              # In-memory server metrics
│   ├── logger.js               # Structured logger + ring buffer for admin
│   └── utils.js                # ids · sanitisation · rate limiter · helpers
├── client/                     # Frontend (no framework, no build step)
│   ├── index.html              # App shell
│   ├── admin.html              # Admin dashboard (self-contained)
│   ├── css/styles.css          # Full design system (themes · glass · anim)
│   └── js/
│       ├── app.js              # Orchestrator + facade
│       ├── ws.js               # Resilient WebSocket client
│       ├── protocol.js         # Mirror of server/protocol.js
│       ├── chat.js             # Global chat controller
│       ├── rooms.js            # Matchmaking controller
│       ├── ai.js               # Streaming assistant UI
│       ├── commands.js         # Slash-command system
│       ├── settings.js         # Settings drawer
│       ├── uploads.js          # Chunked uploader
│       ├── render.js           # Attachment / reaction renderers
│       ├── emoji.js            # Emoji picker + shortcodes
│       ├── lightbox.js         # Fullscreen image viewer
│       ├── particles.js        # Canvas particle background
│       ├── store.js            # Persistent settings store
│       └── ui.js               # toasts · markdown · time · sound
├── assets/images/              # Original SVG artwork & diagrams
├── docs/                       # Deep-dive documentation
├── test/                       # Smoke tests (end-to-end WS checks)
├── uploads/                    # Uploaded files (gitignored)
├── .env.example                # Fully-commented configuration
├── package.json
└── LICENSE                     # MIT
```

---

## ⚡ Performance

Nexus is engineered to stay smooth with thousands of concurrent sockets:

- **`requestAnimationFrame`** batches DOM writes; auto-scroll only when pinned to bottom.
- **Passive scroll/touch listeners** — no jank.
- **CSS variables + GPU transforms** — theme switches and animations are compositor-only.
- **Debounced/throttled** typing broadcasts and reconnect backoff.
- **DocumentFragment** appends + message grouping minimise reflow.
- **O(1) matchmaking** enqueue/dequeue; O(1) metric counters.
- **Ring buffers** cap memory (history, logs, moderation) — no unbounded growth.
- **Full cleanup on disconnect** — rooms, uploads, AI history, presence — **no leaks.**
- **Tiny wire format** `{t,d}` and **48 KB upload chunks** keep frames small.
- **Particle engine pauses** when the tab is hidden.

More: [`docs/performance.md`](docs/performance.md).

---

## 🔒 Security

Built-in protections (see [`docs/security.md`](docs/security.md) for details & production hardening):

- **XSS** — all user text is HTML-escaped on the server *and* rendered as text on the client (defence in depth). The Markdown renderer escapes before introducing any tags.
- **CSWSH** — `Origin` header validated on every WebSocket upgrade (`ALLOWED_ORIGINS`).
- **Rate limiting** — per-connection token bucket for messages + a stricter one for AI.
- **Connection caps** — per-IP and global limits stop socket floods.
- **Input limits** — max message length, max upload size (enforced incrementally), max frame size.
- **Constant-time token compare** for the admin channel.
- **Security headers** — `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`.
- **Local AI** — moderation/assistant data never leaves your infrastructure.

> For public deployments: set a strong `ADMIN_TOKEN`, restrict `ALLOWED_ORIGINS`, terminate TLS at a reverse proxy (`wss://`), and consider a WAF/rate-limiter at the edge.

---

## 🚢 Deployment

Nexus is a single Node process — deploy it anywhere Node runs.

<details>
<summary><b>Nginx reverse proxy (TLS + WebSocket upgrade)</b></summary>

```nginx
server {
  listen 443 ssl http2;
  server_name chat.example.com;
  ssl_certificate     /etc/letsencrypt/live/chat.example.com/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/chat.example.com/privkey.pem;

  location / {
    proxy_pass http://127.0.0.1:4003;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;      # WebSocket upgrade
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_read_timeout 3600s;                    # keep long-lived sockets open
  }
}
```
Then set `ALLOWED_ORIGINS=https://chat.example.com` in `.env`.
</details>

<details>
<summary><b>Docker</b></summary>

```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
ENV NODE_ENV=production PORT=4003
EXPOSE 4003
CMD ["node", "server/index.js"]
```
```bash
docker build -t nexus-chat .
docker run -p 4003:4003 --env-file .env nexus-chat
```
</details>

<details>
<summary><b>systemd service</b></summary>

```ini
[Unit]
Description=Nexus Chat
After=network.target

[Service]
WorkingDirectory=/opt/nexus
ExecStart=/usr/bin/node server/index.js
Restart=always
Environment=NODE_ENV=production
EnvironmentFile=/opt/nexus/.env

[Install]
WantedBy=multi-user.target
```
</details>

Behind **Cloudflare**, enable WebSocket support (on by default) and consider "WebSockets" + caching rules that bypass `/ws`. Full guide: [`docs/deployment.md`](docs/deployment.md).

---

## 📚 Documentation

| Doc | What's inside |
| --- | --- |
| [`docs/architecture.md`](docs/architecture.md) | System design, module responsibilities, data flow |
| [`docs/websocket.md`](docs/websocket.md) | WebSockets from TCP up: handshake, frames, ping/pong, scaling |
| [`docs/api.md`](docs/api.md) | Full WebSocket message protocol + HTTP endpoints |
| [`docs/ai-moderation.md`](docs/ai-moderation.md) | The moderation pipeline, prompts, categories, customising |
| [`docs/llama-cpp.md`](docs/llama-cpp.md) | Installing llama.cpp, models, GPU/CPU, vision, tuning |
| [`docs/security.md`](docs/security.md) | Threat model + hardening checklist |
| [`docs/performance.md`](docs/performance.md) | Optimisations & benchmarking tips |
| [`docs/deployment.md`](docs/deployment.md) | Nginx, Docker, systemd, Cloudflare, scaling |
| [`docs/faq.md`](docs/faq.md) | Frequently asked questions |

---

## 🌍 Browser Support

| Browser | Supported |
| --- | --- |
| Chrome / Edge (Chromium) | ✅ latest 2 |
| Firefox | ✅ latest 2 |
| Safari (macOS/iOS) | ✅ 15+ |
| Opera / Brave / Vivaldi | ✅ |

Requires a modern browser with ES modules, WebSocket, `backdrop-filter`, and the Clipboard API. Gracefully degrades where optional features are missing.

---

## ❓ FAQ

<details><summary><b>Do I need llama.cpp / a GPU to use this?</b></summary>
No. AI is entirely optional and off by default. Without it you still get global chat, matchmaking, uploads, themes, admin — everything except the AI assistant and AI moderation.
</details>

<details><summary><b>Why port 4003?</b></summary>
It's the project's default (configurable via <code>PORT</code>). HTTP and WebSocket share it — no second port needed.
</details>

<details><summary><b>Is there a database?</b></summary>
No — messages live in memory (with capped history ring buffers) for zero-setup simplicity. Uploaded files are written to <code>uploads/</code>. Swapping in Redis/Postgres is a natural extension; see the roadmap.
</details>

<details><summary><b>How do I scale to multiple server instances?</b></summary>
In-memory state means a single instance is the simplest deployment. To scale horizontally, introduce a pub/sub layer (e.g. Redis) to fan-out broadcasts and share matchmaking/presence. See <a href="docs/deployment.md">deployment docs</a>.
</details>

<details><summary><b>Can I use OpenAI / Ollama instead of llama.cpp?</b></summary>
Yes — anything exposing an OpenAI-compatible <code>/v1/chat/completions</code> endpoint. Point <code>LLAMA_CPP_URL</code> at it (and set <code>LLAMA_CPP_API_KEY</code> if needed).
</details>

<details><summary><b>Is my chat data private?</b></summary>
With local AI, content never leaves your server. There's no telemetry, no analytics, no external calls (except to the AI endpoint you configure).
</details>

---

## 🩺 Troubleshooting

| Symptom | Fix |
| --- | --- |
| `EADDRINUSE :4003` | Another process owns the port. Change `PORT` or stop the other process. |
| Client stuck on "connecting" | Check the server is running; behind a proxy, ensure the WebSocket `Upgrade` headers are forwarded. |
| `403` on WS upgrade | Your `Origin` isn't in `ALLOWED_ORIGINS`. Add it (or use `*` in dev). |
| AI says "could not reach the AI server" | Start llama.cpp and verify `curl $LLAMA_CPP_URL/v1/models`. |
| Image moderation not working | You need a **multimodal** model + `VISION_MODEL_URL`. Text-only models auto-disable image AI. |
| Uploads rejected | File exceeds `MAX_UPLOAD_MB`, or `UPLOADS_ENABLED=false`. |

Run the built-in end-to-end check while the server is up:
```bash
npm start           # in one terminal
node test/smoke.mjs # in another → 10/10 checks
```

---

## 🗺️ Roadmap

- [ ] Optional persistence adapter (Redis / SQLite / Postgres)
- [ ] Horizontal scaling via Redis pub/sub
- [ ] End-to-end encryption for private rooms
- [ ] Group rooms & named channels
- [ ] Voice/video via WebRTC signalling over the same socket
- [ ] Pluggable moderation providers
- [ ] i18n / localisation
- [ ] PWA + offline shell

---

## 🤝 Contributing

Contributions are very welcome! 

1. Fork & branch: `git checkout -b feat/amazing-thing`
2. Keep the style: **commented, framework-free, two runtime deps.**
3. `node test/smoke.mjs` should stay green.
4. Open a PR describing the change.

Found a security issue? Please disclose responsibly — see [`docs/security.md`](docs/security.md).

---

## 📜 License

**MIT** © [xlelord9292](https://github.com/xlelord9292). Do anything you like — just keep the notice. See [LICENSE](LICENSE).

---

## 🙏 Acknowledgements & Credits

- [**ws**](https://github.com/websockets/ws) — the rock-solid WebSocket library.
- [**Express**](https://expressjs.com/) — the minimal HTTP layer.
- [**llama.cpp**](https://github.com/ggml-org/llama.cpp) — local LLM inference that makes private AI possible.
- The [WHATWG WebSocket](https://websockets.spec.whatwg.org/) & [RFC 6455](https://datatracker.ietf.org/doc/html/rfc6455) specs.
- All artwork in `assets/images/` is **original SVG** created for this project — no copyrighted assets.

<div align="center">

**If Nexus helped you, please ⭐ the repo — it genuinely helps!**

Made with 💜 for the open-source community · [github.com/xlelord9292](https://github.com/xlelord9292)

</div>
