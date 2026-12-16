import { Redis } from "@upstash/redis";
import type { KeyValueStore, RateWindow } from "./kv";

/** The subset of @upstash/redis used here, kept small so tests can pass a fake. */
export type UpstashLikeRedis = {
  get(key: string): Promise<unknown>;
  set(key: string, value: string, options: { ex: number }): Promise<unknown>;
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<unknown>;
  ttl(key: string): Promise<number>;
};

/**
 * Upstash Redis REST adapter (production serverless path). Works from Vercel
 * functions without a persistent TCP connection.
 */
export class UpstashKeyValueStore implements KeyValueStore {
  readonly name = "upstash";
  private readonly redis: UpstashLikeRedis;

  constructor(redis: UpstashLikeRedis) {
    this.redis = redis;
  }

  async get(key: string): Promise<string | null> {
    const value = await this.redis.get(key);
    if (value === null || value === undefined) return null;
    if (typeof value === "string") return value;
    // @upstash/redis auto-deserializes JSON values; re-serialize for the cache API.
    return JSON.stringify(value);
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    await this.redis.set(key, value, { ex: Math.max(1, Math.trunc(ttlSeconds)) });
  }

  async increment(key: string, ttlSeconds: number): Promise<RateWindow> {
    const windowSeconds = Math.max(1, Math.trunc(ttlSeconds));
    const count = await this.redis.incr(key);
    if (count === 1) await this.redis.expire(key, windowSeconds);
    let ttl = await this.redis.ttl(key);
    if (ttl < 0) {
      await this.redis.expire(key, windowSeconds);
      ttl = windowSeconds;
    }
    return { count, ttlSeconds: Math.max(1, ttl) };
  }
}

export function createUpstashStoreFromEnv(
  env: Record<string, string | undefined> = process.env,
): UpstashKeyValueStore | null {
  const url = env.UPSTASH_REDIS_REST_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  const client = new Redis({ url, token });
  return new UpstashKeyValueStore(client as unknown as UpstashLikeRedis);
}
