// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createUpstashStoreFromEnv,
  getKeyValueStore,
  MemoryKeyValueStore,
  setKeyValueStore,
  TcpRedisKeyValueStore,
  UpstashKeyValueStore,
} from "@/lib/cache";

type CacheGlobal = typeof globalThis & { __theaterKeyValueStore?: unknown };

const ENV_KEYS = ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "REDIS_URL"] as const;
const backup: Record<string, string | undefined> = {};

function resetStoreSingleton() {
  delete (globalThis as CacheGlobal).__theaterKeyValueStore;
}

beforeEach(() => {
  for (const key of ENV_KEYS) {
    backup[key] = process.env[key];
    delete process.env[key];
  }
  resetStoreSingleton();
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (backup[key] === undefined) delete process.env[key];
    else process.env[key] = backup[key];
  }
  resetStoreSingleton();
});

describe("key-value store selection", () => {
  it("falls back to a process-wide memory store when nothing is configured", () => {
    const first = getKeyValueStore();
    expect(first).toBeInstanceOf(MemoryKeyValueStore);
    expect(getKeyValueStore()).toBe(first);

    const replacement = new MemoryKeyValueStore();
    setKeyValueStore(replacement);
    expect(getKeyValueStore()).toBe(replacement);
  });

  it("uses the TCP Redis store for a valid REDIS_URL", () => {
    process.env.REDIS_URL = "redis://localhost:6379";
    expect(getKeyValueStore()).toBeInstanceOf(TcpRedisKeyValueStore);
  });

  it("logs and falls back to memory for an invalid REDIS_URL", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    process.env.REDIS_URL = "http://not-redis";
    try {
      expect(getKeyValueStore()).toBeInstanceOf(MemoryKeyValueStore);
      expect(errorSpy).toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("prefers Upstash REST when both Upstash variables are present", () => {
    process.env.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
    process.env.UPSTASH_REDIS_REST_TOKEN = "token";
    process.env.REDIS_URL = "redis://localhost:6379";
    expect(getKeyValueStore()).toBeInstanceOf(UpstashKeyValueStore);
  });

  it("requires both Upstash variables", () => {
    expect(createUpstashStoreFromEnv({})).toBeNull();
    expect(
      createUpstashStoreFromEnv({ UPSTASH_REDIS_REST_URL: "https://example.upstash.io" }),
    ).toBeNull();
    expect(
      createUpstashStoreFromEnv({
        UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
        UPSTASH_REDIS_REST_TOKEN: "token",
      }),
    ).toBeInstanceOf(UpstashKeyValueStore);
  });
});
