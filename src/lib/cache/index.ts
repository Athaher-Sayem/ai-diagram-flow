import { MemoryKeyValueStore, type KeyValueStore } from "./kv";
import { parseRedisUrl, TcpRedisKeyValueStore } from "./tcp-redis";
import { createUpstashStoreFromEnv } from "./upstash";

export type { KeyValueStore, RateWindow } from "./kv";
export { MemoryKeyValueStore } from "./kv";
export { UpstashKeyValueStore, createUpstashStoreFromEnv } from "./upstash";
export { TcpRedisKeyValueStore, parseRedisUrl, parseRespReply, encodeRespCommand } from "./tcp-redis";

type CacheGlobal = typeof globalThis & {
  __theaterKeyValueStore?: KeyValueStore;
};

function createDefaultStore(): KeyValueStore {
  const upstash = createUpstashStoreFromEnv();
  if (upstash) return upstash;
  const redisUrl = process.env.REDIS_URL;
  if (redisUrl) {
    try {
      return new TcpRedisKeyValueStore(parseRedisUrl(redisUrl));
    } catch (error) {
      console.error(
        "[cache] ignoring invalid REDIS_URL:",
        error instanceof Error ? error.message : "unknown error",
      );
    }
  }
  return new MemoryKeyValueStore();
}

/**
 * Process-wide key-value store: Upstash REST when configured, then REDIS_URL
 * (standard Redis protocol), then an in-memory fallback.
 */
export function getKeyValueStore(): KeyValueStore {
  const globalCache = globalThis as CacheGlobal;
  if (!globalCache.__theaterKeyValueStore) {
    globalCache.__theaterKeyValueStore = createDefaultStore();
  }
  return globalCache.__theaterKeyValueStore;
}

export function setKeyValueStore(store: KeyValueStore): void {
  (globalThis as CacheGlobal).__theaterKeyValueStore = store;
}
