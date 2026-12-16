const DEFAULT_TTL_MS = 15 * 60 * 1000;

export class TtlCache {
  constructor(ttlMs = DEFAULT_TTL_MS) {
    this.ttlMs = ttlMs;
    this.store = new Map();
    this.inFlight = new Map();
  }

  get(key) {
    const entry = this.store.get(key);
    if (!entry) {
      return undefined;
    }

    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }

    return entry.value;
  }

  set(key, value, ttlMs = this.ttlMs) {
    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttlMs,
    });
  }

  async getOrFetch(key, fetcher, ttlMs = this.ttlMs) {
    const cached = this.get(key);
    if (cached !== undefined) {
      return { value: cached, fromCache: true };
    }

    let pending = this.inFlight.get(key);
    if (!pending) {
      pending = Promise.resolve()
        .then(fetcher)
        .then((value) => {
          this.set(key, value, ttlMs);
          return value;
        })
        .finally(() => {
          this.inFlight.delete(key);
        });
      this.inFlight.set(key, pending);
    }

    const value = await pending;
    return { value, fromCache: false };
  }

  clear() {
    this.store.clear();
    this.inFlight.clear();
  }

  get size() {
    return this.store.size;
  }
}
