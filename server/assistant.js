/**
 * assistant.js
 * ---------------------------------------------------------------------------
 * The optional AI Assistant. It streams responses token-by-token over the
 * WebSocket so the UI feels instant. Each in-flight generation is tracked so
 * it can be cancelled by the user ("Stop generating").
 *
 * Conversation memory is kept per-client and trimmed to the configured
 * context budget so long chats don't balloon token usage.
 * ---------------------------------------------------------------------------
 */

import config from './config.js';
import { createLogger } from './logger.js';
import { chatStream } from './llama.js';
import { metrics } from './metrics.js';

const log = createLogger('ai');

const SYSTEM_PROMPT = `You are a helpful, concise AI assistant embedded in a real-time chat app.
Answer clearly. Use Markdown for formatting and fenced code blocks with a language tag for code.
Prefer short, direct answers unless the user asks for depth.`;

// Per-client rolling conversation history.
const histories = new Map(); // clientId -> [{role, content}]
// Per-request abort controllers so users can cancel.
const active = new Map(); // requestId -> AbortController

function getHistory(clientId) {
  if (!histories.has(clientId)) histories.set(clientId, []);
  return histories.get(clientId);
}

/** Trim history to a rough token budget (~4 chars/token heuristic). */
function trim(history) {
  const budgetChars = config.ai.contextLength * 3;
  let total = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    total += history[i].content.length;
    if (total > budgetChars) {
      history.splice(0, i);
      break;
    }
  }
}

/**
 * Stream an assistant reply.
 * @param {object} args
 * @param {string} args.clientId
 * @param {string} args.requestId
 * @param {string} args.prompt
 * @param {(delta:string)=>void} args.onToken
 * @param {(full:string)=>void} args.onDone
 * @param {(err:string)=>void} args.onError
 */
export async function ask({ clientId, requestId, prompt, onToken, onDone, onError }) {
  if (!config.ai.assistant) {
    onError?.('The AI assistant is disabled on this server.');
    return;
  }

  const history = getHistory(clientId);
  history.push({ role: 'user', content: String(prompt).slice(0, 8000) });
  trim(history);

  const controller = new AbortController();
  active.set(requestId, controller);
  metrics.inc('aiRequestsTotal');
  metrics.inc('aiRequestsActive');

  const messages = [{ role: 'system', content: SYSTEM_PROMPT }, ...history];

  try {
    const full = await chatStream(
      messages,
      { signal: controller.signal, maxTokens: config.ai.maxTokens },
      (delta) => onToken?.(delta),
    );
    history.push({ role: 'assistant', content: full });
    trim(history);
    onDone?.(full);
  } catch (err) {
    if (controller.signal.aborted) {
      log.debug('generation cancelled', { requestId });
      onDone?.(''); // graceful stop
    } else {
      log.warn('generation failed', { err: String(err) });
      onError?.(friendlyError(err));
    }
  } finally {
    active.delete(requestId);
    metrics.dec('aiRequestsActive');
  }
}

/** Cancel an in-flight generation. */
export function cancel(requestId) {
  const controller = active.get(requestId);
  if (controller) {
    controller.abort();
    return true;
  }
  return false;
}

/** Forget a client's conversation (on disconnect or /clear). */
export function forget(clientId) {
  histories.delete(clientId);
}

function friendlyError(err) {
  const msg = String(err);
  if (msg.includes('ECONNREFUSED') || msg.includes('fetch failed')) {
    return `Could not reach the AI server at ${config.ai.url}. Is llama.cpp running?`;
  }
  if (msg.includes('abort')) return 'Request timed out.';
  return 'The AI request failed. Check the server logs for details.';
}

export default { ask, cancel, forget };
