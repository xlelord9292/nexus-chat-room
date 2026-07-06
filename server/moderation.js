/**
 * moderation.js
 * ---------------------------------------------------------------------------
 * The AI moderation pipeline.
 *
 * Content flows through a series of *stages*. Each stage is a small, pure-ish
 * function that returns either `null` (nothing to say) or a partial verdict.
 * The final verdict is the most severe of all stage verdicts. This modular
 * design means developers can add/remove stages without touching the core.
 *
 * Stages (in order):
 *   1. Heuristics  — instant, local checks (length, blatant spam, obvious
 *                    malware URLs). Cheap first line of defence, NOT the
 *                    primary classifier.
 *   2. AI classify — sends the content to the configured llama.cpp model and
 *                    asks for a structured JSON verdict across categories.
 *   3. Vision      — (optional) if an image + a vision endpoint is configured.
 *
 * If AI moderation is disabled or the model is unreachable, the pipeline
 * degrades gracefully according to `MODERATION_FAILURE_MODE`.
 * ---------------------------------------------------------------------------
 */

import config from './config.js';
import { createLogger } from './logger.js';
import { chat } from './llama.js';
import { DECISION, CATEGORIES } from './protocol.js';
import { metrics } from './metrics.js';

const log = createLogger('mod');

// In-memory moderation log (the admin dashboard reads this; retention below).
const modLog = [];
const MAX_LOG = 2000;

function record(entry) {
  modLog.push(entry);
  if (modLog.length > MAX_LOG) modLog.shift();
  metrics.inc('moderationChecks');
  if (entry.decision === DECISION.BLOCK) metrics.inc('moderationBlocked');
  if (entry.decision === DECISION.WARN) metrics.inc('moderationWarned');
}

/** Purge log entries older than the configured retention window. */
export function pruneLog() {
  const days = config.moderation.logRetentionDays;
  if (!days) return;
  const cutoff = Date.now() - days * 86400_000;
  for (let i = modLog.length - 1; i >= 0; i--) {
    if (modLog[i].ts < cutoff) modLog.splice(i, 1);
  }
}

export function recentModLog(limit = 200) {
  return modLog.slice(-limit).reverse();
}

/* --------------------------------------------------------------- severity */

const SEVERITY = { [DECISION.ALLOW]: 0, [DECISION.WARN]: 1, [DECISION.BLOCK]: 2 };

function mostSevere(a, b) {
  if (!a) return b;
  if (!b) return a;
  return SEVERITY[b.decision] > SEVERITY[a.decision] ? b : a;
}

/* -------------------------------------------------------------- stage 1: heuristics */

// A few obvious, low-false-positive patterns. These are a *safety net*, not
// the main classifier — the AI does the heavy lifting.
const URL_RE = /https?:\/\/[^\s]+/gi;
const SUSPICIOUS_TLD = /\.(zip|mov|xyz|top|tk|ml|ga|cf|gq)(\/|$|\b)/i;
const REPEAT_RE = /(.)\1{15,}/; // 16+ identical chars in a row

function heuristics(text) {
  if (!text) return null;

  // Extreme repetition = spam/flooding.
  if (REPEAT_RE.test(text)) {
    return {
      decision: DECISION.WARN,
      category: 'spam',
      confidence: 0.7,
      reason: 'Excessive character repetition detected.',
      stage: 'heuristics',
    };
  }

  // Links to notoriously abused TLDs get flagged for the AI to inspect,
  // but on their own only warrant a warning.
  const urls = text.match(URL_RE) || [];
  for (const url of urls) {
    if (SUSPICIOUS_TLD.test(url)) {
      return {
        decision: DECISION.WARN,
        category: 'phishing',
        confidence: 0.55,
        reason: `Link uses a frequently-abused TLD: ${url}`,
        stage: 'heuristics',
      };
    }
  }
  return null;
}

/* -------------------------------------------------------------- stage 2: AI classify */

const SYSTEM_PROMPT = `You are a strict but fair content-moderation classifier for a public chat app.
Classify the USER content into exactly one primary category from this list:
${CATEGORIES.join(', ')}.

Then decide an action:
- "allow": safe content.
- "warn":  borderline / mildly inappropriate; allowed but flagged.
- "block": clearly violating (harassment, hate speech, sexual content involving minors, credible threats, doxxing, malware/phishing, scams, explicit NSFW, gore, self-harm encouragement, terrorism, illegal activity).

Child-safety violations must ALWAYS be "block" with confidence 1.0.

Respond with ONLY a compact JSON object, no prose, of the exact shape:
{"category":"<one of the list>","decision":"allow|warn|block","confidence":<0..1>,"reason":"<short reason>"}`;

async function aiClassify(text) {
  if (!config.ai.moderation || !text) return null;
  metrics.inc('aiRequestsActive');
  try {
    const raw = await chat(
      [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: text.slice(0, 4000) },
      ],
      {
        temperature: 0, // deterministic classification
        maxTokens: 200,
        responseFormat: { type: 'json_object' },
      },
    );

    const parsed = parseVerdict(raw);
    if (!parsed) return null;
    return { ...parsed, stage: 'ai' };
  } catch (err) {
    log.warn('AI classify failed', { err: String(err) });
    metrics.inc('errors');
    // Fail open or closed depending on configuration.
    if (config.moderation.failureMode === 'block') {
      return {
        decision: DECISION.BLOCK,
        category: 'other',
        confidence: 0.5,
        reason: 'Moderation service unavailable (fail-closed).',
        stage: 'ai-error',
      };
    }
    return null;
  } finally {
    metrics.dec('aiRequestsActive');
  }
}

/** Robustly extract the JSON verdict from a model response. */
function parseVerdict(raw) {
  if (!raw) return null;
  // Models sometimes wrap JSON in ```json fences or add stray text.
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) return null;
  let obj;
  try {
    obj = JSON.parse(match[0]);
  } catch {
    return null;
  }
  const decision = String(obj.decision || '').toLowerCase();
  if (![DECISION.ALLOW, DECISION.WARN, DECISION.BLOCK].includes(decision)) return null;
  return {
    decision,
    category: CATEGORIES.includes(obj.category) ? obj.category : 'other',
    confidence: Math.max(0, Math.min(1, Number(obj.confidence) || 0.5)),
    reason: String(obj.reason || '').slice(0, 240),
  };
}

/* -------------------------------------------------------------- stage 3: vision */

async function visionClassify(imageDataUrl) {
  if (!config.vision.enabled || !imageDataUrl) return null;
  metrics.inc('aiRequestsActive');
  try {
    const raw = await chat(
      [
        { role: 'system', content: SYSTEM_PROMPT },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Moderate this image.' },
            { type: 'image_url', image_url: { url: imageDataUrl } },
          ],
        },
      ],
      { temperature: 0, maxTokens: 200, model: config.vision.modelName || undefined },
      config.vision.url,
    );
    const parsed = parseVerdict(raw);
    return parsed ? { ...parsed, stage: 'vision' } : null;
  } catch (err) {
    log.warn('Vision classify failed', { err: String(err) });
    return null;
  } finally {
    metrics.dec('aiRequestsActive');
  }
}

/* -------------------------------------------------------------- public API */

/**
 * Moderate a piece of content.
 *
 * @param {object} input
 * @param {string} [input.text]      Text content (message, username, room name…)
 * @param {string} [input.image]     Optional image data URL for vision models.
 * @param {string} [input.kind]      What is being moderated (for logs).
 * @param {string} [input.actor]     Username/id responsible (for logs).
 * @returns {Promise<object>} verdict { decision, category, confidence, reason, ts, … }
 */
export async function moderate(input = {}) {
  const { text = '', image = null, kind = 'message', actor = 'unknown' } = input;

  // Fast path: moderation entirely disabled.
  if (!config.ai.moderation) {
    return { decision: DECISION.ALLOW, category: 'safe', confidence: 1, reason: 'Moderation disabled', kind, actor, ts: Date.now(), stage: 'disabled' };
  }

  let verdict = heuristics(text);

  // Run the AI classifier (text) and vision classifier (image) in parallel.
  const [aiVerdict, visVerdict] = await Promise.all([
    aiClassify(text),
    image ? visionClassify(image) : Promise.resolve(null),
  ]);

  verdict = mostSevere(verdict, aiVerdict);
  verdict = mostSevere(verdict, visVerdict);

  // Nothing flagged → allow.
  if (!verdict) {
    verdict = { decision: DECISION.ALLOW, category: 'safe', confidence: 0.9, reason: 'No issues detected.', stage: 'clean' };
  }

  // Enforce the confidence threshold: a low-confidence "block" is downgraded
  // to a "warn" so borderline calls don't over-censor.
  if (
    verdict.decision === DECISION.BLOCK &&
    verdict.category !== 'child_safety' &&
    verdict.confidence < config.moderation.threshold
  ) {
    verdict = { ...verdict, decision: DECISION.WARN, reason: verdict.reason + ' (below block threshold)' };
  }

  const full = { ...verdict, kind, actor, ts: Date.now() };
  record(full);
  if (full.decision !== DECISION.ALLOW) {
    log.info('moderation flag', { kind, actor, decision: full.decision, category: full.category });
  }
  return full;
}

export { DECISION };
export default { moderate, recentModLog, pruneLog };
