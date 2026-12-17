// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { MemoryKeyValueStore } from "@/lib/cache";
import {
  lessonCacheKey,
  readCachedLesson,
  toCachedContent,
  writeCachedLesson,
  type CachedLessonContent,
} from "@/lib/cache/lesson-cache";
import {
  encodeRespCommand,
  parseRedisUrl,
  parseRespReply,
  TcpRedisKeyValueStore,
} from "@/lib/cache/tcp-redis";
import { UpstashKeyValueStore, type UpstashLikeRedis } from "@/lib/cache/upstash";
import type { StoredLesson } from "@/lib/lessons/store";
import { computeTopicHash } from "@/lib/lessons/topic-hash";
import type { LessonTurn } from "@/lib/lessons/types";
import { TINY_POSITIONED, TINY_SCENE } from "../fixtures/positioned-scene";
import { makeValidPlan } from "../fixtures/lesson-plan";

const INITIAL_TURN: LessonTurn = {
  id: "turn-initial",
  question: null,
  sections: [
    {
      id: "intro",
      heading: "Queue the job",
      stepIds: ["s1", "s2"],
      body: "The API accepts a job and hands it to the worker.",
    },
  ],
  followUps: ["What happens if the worker crashes?"],
  createdAt: "2026-01-01T00:00:00.000Z",
};

const FOLLOW_UP_TURN: LessonTurn = {
  id: "turn-followup",
  question: "What happens if the worker crashes?",
  sections: [
    {
      id: "retry",
      heading: "Retry",
      stepIds: ["s5"],
      body: "The queue retries the job after a short delay.",
    },
  ],
  followUps: [],
};

function validContent(): CachedLessonContent {
  return {
    topic: "How a tiny test queue works",
    material: null,
    scene: structuredClone(TINY_SCENE),
    positioned: structuredClone(TINY_POSITIONED),
    turns: [structuredClone(INITIAL_TURN)],
  };
}

function storedLesson(overrides: Partial<StoredLesson> = {}): StoredLesson {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    topic: "How a tiny test queue works",
    material: null,
    scene: structuredClone(TINY_SCENE),
    positioned: structuredClone(TINY_POSITIONED),
    turns: [structuredClone(INITIAL_TURN), structuredClone(FOLLOW_UP_TURN)],
    sessionId: "ses_test",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
    ...overrides,
  };
}

describe("computeTopicHash", () => {
  it("ignores case and extra whitespace but distinguishes different topics", () => {
    const a = computeTopicHash({ topic: "  How   Redis\tworks ", material: null });
    const b = computeTopicHash({ topic: "how redis works", material: null });
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(computeTopicHash({ topic: "how redis works?", material: null })).not.toBe(a);
    expect(computeTopicHash({ topic: "how redis works", material: "notes" })).not.toBe(a);
  });

  it("normalizes pasted material and treats missing material as null", () => {
    expect(computeTopicHash({ topic: "t", material: "A  B" })).toBe(
      computeTopicHash({ topic: "t", material: "a b" }),
    );
    expect(computeTopicHash({ topic: "t" })).toBe(
      computeTopicHash({ topic: "t", material: null }),
    );
  });
});

describe("MemoryKeyValueStore", () => {
  it("stores, expires and increments fixed windows", async () => {
    let now = 1_000_000;
    const store = new MemoryKeyValueStore(() => now);
    expect(await store.get("missing")).toBeNull();

    await store.set("key", "value", 10);
    expect(await store.get("key")).toBe("value");
    now += 10_001;
    expect(await store.get("key")).toBeNull();

    expect(await store.increment("count", 60)).toEqual({ count: 1, ttlSeconds: 60 });
    now += 20_000;
    expect(await store.increment("count", 60)).toEqual({ count: 2, ttlSeconds: 40 });
    now += 40_000;
    expect(await store.increment("count", 60)).toEqual({ count: 1, ttlSeconds: 60 });
  });
});

describe("UpstashKeyValueStore", () => {
  function fakeRedis(overrides: Partial<UpstashLikeRedis> = {}) {
    const calls: unknown[][] = [];
    const redis: UpstashLikeRedis = {
      get: vi.fn(async (key: string) => {
        calls.push(["get", key]);
        return "stored-value";
      }),
      set: vi.fn(async (...args: [string, string, { ex: number }]) => {
        calls.push(["set", ...args]);
        return "OK";
      }),
      incr: vi.fn(async (key: string) => {
        calls.push(["incr", key]);
        return 1;
      }),
      expire: vi.fn(async (key: string, seconds: number) => {
        calls.push(["expire", key, seconds]);
        return 1;
      }),
      ttl: vi.fn(async (key: string) => {
        calls.push(["ttl", key]);
        return 55;
      }),
      ...overrides,
    };
    return { redis, calls };
  }

  it("maps get, set and increment to Upstash commands", async () => {
    const { redis, calls } = fakeRedis();
    const store = new UpstashKeyValueStore(redis);

    expect(store.name).toBe("upstash");
    expect(await store.get("k")).toBe("stored-value");
    await store.set("k", "v", 120.9);
    expect(await store.increment("rl", 60)).toEqual({ count: 1, ttlSeconds: 55 });

    expect(calls).toEqual([
      ["get", "k"],
      ["set", "k", "v", { ex: 120 }],
      ["incr", "rl"],
      ["expire", "rl", 60],
      ["ttl", "rl"],
    ]);
  });

  it("re-serializes auto-deserialized JSON and repairs missing TTLs", async () => {
    const { redis, calls } = fakeRedis({
      get: vi.fn(async () => ({ topic: "json" })),
      incr: vi.fn(async () => 3),
      ttl: vi.fn(async () => -1),
    });
    const store = new UpstashKeyValueStore(redis);
    expect(await store.get("k")).toBe('{"topic":"json"}');
    expect(await store.increment("rl", 60)).toEqual({ count: 3, ttlSeconds: 60 });
    expect(calls).toContainEqual(["expire", "rl", 60]);
    expect(await new UpstashKeyValueStore(fakeRedis({ get: vi.fn(async () => null) }).redis).get("k")).toBeNull();
  });
});

describe("RESP protocol helpers", () => {
  it("encodes commands as RESP arrays", () => {
    expect(encodeRespCommand(["SET", "key", "value"]).toString("utf8")).toBe(
      "*3\r\n$3\r\nSET\r\n$3\r\nkey\r\n$5\r\nvalue\r\n",
    );
  });

  it("parses simple, integer, bulk, null and array replies and waits for more bytes", () => {
    const buffer = Buffer.from(
      "+OK\r\n:42\r\n$5\r\nhello\r\n$-1\r\n*2\r\n+a\r\n:1\r\n",
      "utf8",
    );
    let offset = 0;
    const values: unknown[] = [];
    while (offset < buffer.length) {
      const parsed = parseRespReply(buffer, offset);
      expect(parsed).not.toBeNull();
      values.push(parsed!.value);
      offset = parsed!.nextOffset;
    }
    expect(values).toEqual(["OK", 42, "hello", null, ["a", 1]]);

    expect(parseRespReply(Buffer.from("$5\r\nhel", "utf8"), 0)).toBeNull();
    expect(() => parseRespReply(Buffer.from("-ERR nope\r\n", "utf8"), 0)).toThrow(/Redis error/);
    expect(() => parseRespReply(Buffer.from("?wat\r\n", "utf8"), 0)).toThrow(/Unknown RESP/);
  });

  it("parses redis URLs including auth, database and TLS", () => {
    expect(parseRedisUrl("redis://localhost:6380/2")).toEqual({
      host: "localhost",
      port: 6380,
      username: undefined,
      password: undefined,
      database: 2,
      tls: false,
    });
    expect(parseRedisUrl("rediss://user:p%40ss@redis.example.com")).toEqual({
      host: "redis.example.com",
      port: 6379,
      username: "user",
      password: "p@ss",
      database: undefined,
      tls: true,
    });
    expect(() => parseRedisUrl("http://localhost")).toThrow(/REDIS_URL/);
  });

  it("rejects when no Redis server is reachable (fail fast for fail-open callers)", async () => {
    const store = new TcpRedisKeyValueStore({
      host: "127.0.0.1",
      port: 1,
      tls: false,
    });
    await expect(store.get("key")).rejects.toThrow();
  });
});

describe("lesson cache", () => {
  it("round-trips valid content through the store", async () => {
    const store = new MemoryKeyValueStore();
    const content = validContent();
    await writeCachedLesson("hash-1", content, store);
    expect(await store.get(lessonCacheKey("hash-1"))).toContain("How a tiny test queue works");
    expect(await readCachedLesson("hash-1", store)).toEqual(content);
    expect(await readCachedLesson("hash-other", store)).toBeNull();
  });

  it("rejects corrupted JSON and scenes that fail validation", async () => {
    const store = new MemoryKeyValueStore();
    await store.set(lessonCacheKey("bad-json"), "{not json", 60);
    expect(await readCachedLesson("bad-json", store)).toBeNull();

    const broken = validContent();
    broken.scene = {
      ...broken.scene,
      edges: [{ ...broken.scene.edges[0], to: "ghost-node" }],
    };
    await store.set(lessonCacheKey("bad-scene"), JSON.stringify(broken), 60);
    expect(await readCachedLesson("bad-scene", store)).toBeNull();

    await store.set(lessonCacheKey("missing-turns"), JSON.stringify({ ...validContent(), turns: [] }), 60);
    expect(await readCachedLesson("missing-turns", store)).toBeNull();
  });

  it("fails open when the store throws", async () => {
    const failing = new MemoryKeyValueStore();
    failing.get = vi.fn(async () => {
      throw new Error("redis down");
    });
    failing.set = vi.fn(async () => {
      throw new Error("redis down");
    });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      expect(await readCachedLesson("hash", failing)).toBeNull();
      await expect(writeCachedLesson("hash", validContent(), failing)).resolves.toBeUndefined();
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("accepts legacy cached payloads without a plan and preserves valid plans", async () => {
    const store = new MemoryKeyValueStore();
    const legacy = validContent();
    delete (legacy as { plan?: unknown }).plan;
    await store.set(lessonCacheKey("legacy"), JSON.stringify(legacy), 60);
    const readLegacy = await readCachedLesson("legacy", store);
    expect(readLegacy?.scene.title).toBe(TINY_SCENE.title);
    expect(readLegacy?.plan ?? null).toBeNull();

    const plan = makeValidPlan();
    const withPlan = { ...validContent(), plan };
    await store.set(lessonCacheKey("with-plan"), JSON.stringify(withPlan), 60);
    const readPlan = await readCachedLesson("with-plan", store);
    expect(readPlan?.plan).toEqual(plan);

    const invalidPlan = { ...validContent(), plan: { version: 1, chapters: [] } };
    await store.set(lessonCacheKey("bad-plan"), JSON.stringify(invalidPlan), 60);
    expect(await readCachedLesson("bad-plan", store)).toBeNull();
  });

  it("copies a stored plan into cached content without sharing references", () => {
    const plan = makeValidPlan();
    const content = toCachedContent(storedLesson({ plan }));
    expect(content.plan).toEqual(plan);
    expect(content.plan).not.toBe(plan);
    expect(toCachedContent(storedLesson({ plan: null })).plan).toBeNull();
  });

  it("keeps only the initial answer turn when building cached content", () => {
    const content = toCachedContent(storedLesson());
    expect(content.turns).toHaveLength(1);
    expect(content.turns[0].id).toBe("turn-initial");
    expect(content.turns[0].question).toBeNull();
    expect(content.scene.title).toBe(TINY_SCENE.title);

    const mutated = structuredClone(content);
    mutated.scene.title = "changed";
    expect(TINY_SCENE.title).not.toBe("changed");
  });

  it("handles a stored lesson with no turns without crashing", () => {
    expect(toCachedContent(storedLesson({ turns: [] })).turns).toEqual([]);
  });
});
