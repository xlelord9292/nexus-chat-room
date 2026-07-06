/**
 * matchmaking.js
 * ---------------------------------------------------------------------------
 * The Omegle/Emerald-style 1:1 matchmaking engine.
 *
 * Design goals:
 *   • O(1) enqueue / dequeue using a doubly-linked queue via a Map + array.
 *   • Never match a user with themselves or a partner they just skipped.
 *   • Graceful handling of disconnects mid-match.
 *   • A "cool-down" so skipping doesn't immediately re-pair the same two.
 *
 * The engine is transport-agnostic: it only deals in opaque `clientId`s and
 * emits events. The WebSocket hub wires those events to actual sockets.
 * ---------------------------------------------------------------------------
 */

import { EventEmitter } from 'node:events';
import { shortId } from './utils.js';

export class Matchmaker extends EventEmitter {
  constructor() {
    super();
    /** @type {string[]} FIFO queue of waiting client ids. */
    this.queue = [];
    /** @type {Set<string>} fast membership test for the queue. */
    this.queued = new Set();
    /** @type {Map<string, {roomId:string, partnerId:string}>} */
    this.partners = new Map();
    /** @type {Map<string, Set<string>>} recent partners to avoid re-pairing. */
    this.recent = new Map();
  }

  /** Number of users currently waiting for a match. */
  get queueSize() {
    return this.queue.length;
  }

  /** Number of active 1:1 rooms. */
  get roomCount() {
    return this.partners.size / 2;
  }

  _remember(a, b) {
    if (!this.recent.has(a)) this.recent.set(a, new Set());
    if (!this.recent.has(b)) this.recent.set(b, new Set());
    this.recent.get(a).add(b);
    this.recent.get(b).add(a);
    // Forget the cool-down after a short delay so pairs can re-match later.
    setTimeout(() => {
      this.recent.get(a)?.delete(b);
      this.recent.get(b)?.delete(a);
    }, 8000).unref?.();
  }

  _blocked(a, b) {
    return this.recent.get(a)?.has(b) || this.recent.get(b)?.has(a);
  }

  /**
   * Enter the matchmaking queue. If a compatible partner is waiting, an
   * immediate `match` event fires; otherwise a `waiting` event fires.
   */
  find(clientId) {
    // If already matched, ignore.
    if (this.partners.has(clientId)) return;
    if (this.queued.has(clientId)) return;

    // Try to find the first waiting user who isn't blocked.
    for (let i = 0; i < this.queue.length; i++) {
      const candidate = this.queue[i];
      if (candidate === clientId) continue;
      if (this._blocked(clientId, candidate)) continue;

      // Remove candidate from the queue.
      this.queue.splice(i, 1);
      this.queued.delete(candidate);

      const roomId = 'r_' + shortId(6);
      this.partners.set(clientId, { roomId, partnerId: candidate });
      this.partners.set(candidate, { roomId, partnerId: clientId });

      this.emit('match', { roomId, a: clientId, b: candidate });
      return;
    }

    // No partner available — join the queue.
    this.queue.push(clientId);
    this.queued.add(clientId);
    this.emit('waiting', { clientId, position: this.queue.length });
  }

  /** Leave the queue without matching. */
  cancel(clientId) {
    if (this.queued.has(clientId)) {
      this.queue = this.queue.filter((id) => id !== clientId);
      this.queued.delete(clientId);
      this.emit('cancelled', { clientId });
    }
  }

  /**
   * Skip the current partner. Both users are un-paired; the skipper is
   * immediately re-queued to find someone new, and the (ex-)partner is
   * notified so their client can decide whether to re-queue.
   */
  skip(clientId) {
    const link = this.partners.get(clientId);
    if (!link) {
      // Not matched — just (re)enter the queue.
      this.find(clientId);
      return;
    }
    const { roomId, partnerId } = link;
    this.partners.delete(clientId);
    this.partners.delete(partnerId);
    this._remember(clientId, partnerId);

    this.emit('unmatched', { roomId, initiator: clientId, partnerId });

    // Re-queue the skipper right away for a smooth "next" experience.
    this.find(clientId);
  }

  /** Handle a hard disconnect: clean up queue + any active room. */
  disconnect(clientId) {
    this.cancel(clientId);
    const link = this.partners.get(clientId);
    if (link) {
      const { roomId, partnerId } = link;
      this.partners.delete(clientId);
      this.partners.delete(partnerId);
      this.emit('unmatched', {
        roomId,
        initiator: clientId,
        partnerId,
        disconnected: true,
      });
    }
    this.recent.delete(clientId);
  }

  /** Get the partner id for a client, or null. */
  partnerOf(clientId) {
    return this.partners.get(clientId)?.partnerId ?? null;
  }

  /** Get the room id for a client, or null. */
  roomOf(clientId) {
    return this.partners.get(clientId)?.roomId ?? null;
  }
}

export default Matchmaker;
