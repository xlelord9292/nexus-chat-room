/**
 * store.js
 * ---------------------------------------------------------------------------
 * A tiny reactive settings/state store persisted to localStorage. Components
 * subscribe to changes so the UI stays in sync (e.g. theme toggles, sound).
 * ---------------------------------------------------------------------------
 */

const KEY = 'nexus.settings.v1';

const DEFAULTS = {
  theme: 'dark', // 'dark' | 'light'
  sound: true,
  notifications: false,
  animations: true,
  // Client-side AI/config overrides (the server is the source of truth, but
  // users can point the UI at a different WebSocket for advanced setups).
  wsUrl: '',
  temperature: 0.7,
  maxTokens: 1024,
  readReceipts: true,
  enterToSend: true,
};

function load() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

class Store {
  constructor() {
    this.state = load();
    this.subs = new Set();
  }
  get(key) {
    return this.state[key];
  }
  set(key, value) {
    this.state[key] = value;
    this._persist();
    this._notify(key, value);
  }
  patch(obj) {
    Object.assign(this.state, obj);
    this._persist();
    for (const [k, v] of Object.entries(obj)) this._notify(k, v);
  }
  subscribe(fn) {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  }
  _notify(key, value) {
    this.subs.forEach((fn) => fn(key, value, this.state));
  }
  _persist() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.state));
    } catch {
      /* storage full/blocked — ignore */
    }
  }
}

export const store = new Store();
export default store;
