/**
 * llama.js
 * ---------------------------------------------------------------------------
 * A thin client for the llama.cpp HTTP server (and any OpenAI-compatible
 * endpoint such as Ollama, LM Studio, vLLM, or the OpenAI API itself).
 *
 * We use the `/v1/chat/completions` route because llama.cpp's `server`
 * binary exposes an OpenAI-compatible API. This lets the same code target a
 * self-hosted model or a hosted provider by only changing the base URL.
 *
 * Nothing here loads model weights — the model is loaded by llama.cpp when
 * you start its server. This module merely sends prompts over HTTP.
 * ---------------------------------------------------------------------------
 */

import config from './config.js';
import { createLogger } from './logger.js';

const log = createLogger('llama');

/** Build request headers, including an optional bearer token. */
function headers(extra = {}) {
  const h = { 'Content-Type': 'application/json', ...extra };
  if (config.ai.apiKey) h.Authorization = `Bearer ${config.ai.apiKey}`;
  return h;
}

/**
 * Non-streaming chat completion. Returns the assistant's full text.
 * Uses AbortController so a slow/hung server can't block us forever.
 */
export async function chat(messages, opts = {}, baseUrl = config.ai.url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opts.timeout ?? config.ai.timeout);

  try {
    const res = await fetch(`${baseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: headers(),
      signal: controller.signal,
      body: JSON.stringify({
        model: opts.model ?? config.ai.modelName,
        messages,
        temperature: opts.temperature ?? config.ai.temperature,
        top_p: opts.topP ?? config.ai.topP,
        top_k: opts.topK ?? config.ai.topK,
        max_tokens: opts.maxTokens ?? config.ai.maxTokens,
        stream: false,
        ...(opts.responseFormat ? { response_format: opts.responseFormat } : {}),
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`llama.cpp responded ${res.status}: ${body.slice(0, 200)}`);
    }

    const json = await res.json();
    return json.choices?.[0]?.message?.content ?? '';
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Streaming chat completion (Server-Sent Events). Invokes `onToken(text)` for
 * each delta and resolves with the full concatenated text. Pass an external
 * `AbortSignal` via `opts.signal` to support user-initiated cancellation.
 */
export async function chatStream(messages, opts = {}, onToken) {
  const controller = new AbortController();
  // If a caller signal aborts, propagate to our controller.
  if (opts.signal) {
    if (opts.signal.aborted) controller.abort();
    else opts.signal.addEventListener('abort', () => controller.abort(), { once: true });
  }
  const timeout = setTimeout(
    () => controller.abort(),
    opts.timeout ?? config.ai.timeout * 4, // streaming may take longer
  );

  let full = '';
  try {
    const res = await fetch(`${config.ai.url}/v1/chat/completions`, {
      method: 'POST',
      headers: headers(),
      signal: controller.signal,
      body: JSON.stringify({
        model: opts.model ?? config.ai.modelName,
        messages,
        temperature: opts.temperature ?? config.ai.temperature,
        top_p: opts.topP ?? config.ai.topP,
        top_k: opts.topK ?? config.ai.topK,
        max_tokens: opts.maxTokens ?? config.ai.maxTokens,
        stream: true,
      }),
    });

    if (!res.ok || !res.body) {
      const body = await res.text().catch(() => '');
      throw new Error(`llama.cpp responded ${res.status}: ${body.slice(0, 200)}`);
    }

    // Parse the SSE stream line by line.
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let idx;
      while ((idx = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') return full;
        try {
          const json = JSON.parse(payload);
          const delta = json.choices?.[0]?.delta?.content ?? '';
          if (delta) {
            full += delta;
            onToken?.(delta);
          }
        } catch {
          /* ignore partial/keepalive lines */
        }
      }
    }
    return full;
  } finally {
    clearTimeout(timeout);
  }
}

/** Probe whether the llama.cpp server is reachable and responding. */
export async function health(baseUrl = config.ai.url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    // llama.cpp exposes /health; OpenAI-compatible servers expose /v1/models.
    const res = await fetch(`${baseUrl}/v1/models`, {
      headers: headers(),
      signal: controller.signal,
    }).catch(() => fetch(`${baseUrl}/health`, { signal: controller.signal }));
    return { ok: !!res && res.ok, status: res?.status ?? 0 };
  } catch (err) {
    log.debug('health check failed', { err: String(err) });
    return { ok: false, status: 0 };
  } finally {
    clearTimeout(timeout);
  }
}

export default { chat, chatStream, health };
