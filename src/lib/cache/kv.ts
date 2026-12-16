export type RateWindow = {
  count: number;
  /** Seconds until the current window expires. */
  ttlSeconds: number;
};

/** Small key-value + counter contract used for lesson caching and rate limits. */
export interface KeyValueStore {
  readonly name: string;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  /** Increments a fixed-window counter, setting the TTL on first use. */
  increment(key: string, ttlSeconds: number): Promise<RateWindow>;
}

type Entry = { value: string; expiresAt: number };

/** Per-process fallback when no Redis is configured (dev, tests, serverless fallback). */
export class MemoryKeyValueStore implements KeyValueStore {
  readonly name = "memory";
  private readonly entries = new Map<string, Entry>();
  private readonly now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  private liveEntry(key: string): Entry | null {
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= this.now()) {
      this.entries.delete(key);
      return null;
    }
    return entry;
  }

  async get(key: string): Promise<string | null> {
    return this.liveEntry(key)?.value ?? null;
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    this.entries.set(key, {
      value,
      expiresAt: this.now() + Math.max(1, Math.trunc(ttlSeconds)) * 1000,
    });
  }

  async increment(key: string, ttlSeconds: number): Promise<RateWindow> {
    const ttlMs = Math.max(1, Math.trunc(ttlSeconds)) * 1000;
    const existing = this.liveEntry(key);
    const count = existing ? Number(existing.value) + 1 : 1;
    const expiresAt = existing ? existing.expiresAt : this.now() + ttlMs;
    this.entries.set(key, { value: String(count), expiresAt });
    return {
      count,
      ttlSeconds: Math.max(1, Math.ceil((expiresAt - this.now()) / 1000)),
    };
  }
}
