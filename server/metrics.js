/**
 * metrics.js
 * ---------------------------------------------------------------------------
 * Lightweight, in-memory server metrics used by the admin dashboard and the
 * `/ping` HTTP health endpoint. Everything here is O(1) to update so it adds
 * negligible overhead to the hot path.
 * ---------------------------------------------------------------------------
 */

import os from 'node:os';

const startedAt = Date.now();

const counters = {
  connectionsTotal: 0,
  connectionsCurrent: 0,
  messagesTotal: 0,
  roomsMatched: 0,
  roomsCurrent: 0,
  queueSize: 0,
  uploadsTotal: 0,
  uploadBytes: 0,
  aiRequestsTotal: 0,
  aiRequestsActive: 0,
  moderationChecks: 0,
  moderationBlocked: 0,
  moderationWarned: 0,
  errors: 0,
};

// Rolling per-second message rate (last 60 buckets).
const rateBuckets = new Array(60).fill(0);
let lastBucket = Math.floor(Date.now() / 1000) % 60;

function tickBucket() {
  const cur = Math.floor(Date.now() / 1000) % 60;
  if (cur !== lastBucket) {
    // Clear all buckets we skipped over.
    let i = (lastBucket + 1) % 60;
    while (i !== cur) {
      rateBuckets[i] = 0;
      i = (i + 1) % 60;
    }
    rateBuckets[cur] = 0;
    lastBucket = cur;
  }
}

export const metrics = {
  inc(key, by = 1) {
    if (key in counters) counters[key] += by;
    if (key === 'messagesTotal') {
      tickBucket();
      rateBuckets[lastBucket] += by;
    }
  },
  dec(key, by = 1) {
    if (key in counters) counters[key] = Math.max(0, counters[key] - by);
  },
  set(key, value) {
    if (key in counters) counters[key] = value;
  },
  get(key) {
    return counters[key];
  },

  /** A full snapshot for the admin dashboard. */
  snapshot() {
    tickBucket();
    const mem = process.memoryUsage();
    const load = os.loadavg();
    const msgPerMin = rateBuckets.reduce((a, b) => a + b, 0);

    return {
      uptimeMs: Date.now() - startedAt,
      startedAt,
      counters: { ...counters },
      messagesPerMinute: msgPerMin,
      memory: {
        rss: mem.rss,
        heapUsed: mem.heapUsed,
        heapTotal: mem.heapTotal,
        external: mem.external,
      },
      system: {
        platform: process.platform,
        nodeVersion: process.version,
        cpus: os.cpus().length,
        loadAvg: load,
        totalMem: os.totalmem(),
        freeMem: os.freemem(),
      },
    };
  },
};

export default metrics;
