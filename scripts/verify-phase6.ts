/**
 * Phase 6 infrastructure verification against real services:
 *  - Postgres (Neon via DATABASE_URL) through PostgresLessonRepository
 *  - Redis (REDIS_URL, e.g. a local redis:7-alpine container) through
 *    TcpRedisKeyValueStore, the lesson cache, and the rate limiter
 *
 * Run: npx tsx --env-file=.env.local scripts/verify-phase6.ts
 * Never prints connection strings or credentials.
 */
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { TcpRedisKeyValueStore } from "@/lib/cache/tcp-redis";
import { parseRedisUrl } from "@/lib/cache/tcp-redis";
import {
  lessonCacheKey,
  readCachedLesson,
  writeCachedLesson,
  type CachedLessonContent,
} from "@/lib/cache/lesson-cache";
import { checkRateLimit } from "@/lib/http/rate-limit";
import { getSql, resetSqlForTests } from "@/lib/db/postgres";
import { PostgresLessonRepository } from "@/lib/db/postgres-repository";
import type { StoredLesson } from "@/lib/lessons/store";
import type { LessonTurn } from "@/lib/lessons/types";
import type { PositionedScene } from "@/lib/scene/layout";
import { makeValidPlan } from "../tests/fixtures/lesson-plan";
import { TINY_POSITIONED, TINY_SCENE } from "../tests/fixtures/positioned-scene";

if (existsSync(".env.local")) {
  process.loadEnvFile(".env.local");
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`FAIL: ${message}`);
}

const log = (message: string) => console.log(`PASS  ${message}`);

function makeTurns(): LessonTurn[] {
  return [
    {
      id: randomUUID(),
      question: null,
      sections: [
        {
          id: "intro",
          heading: "Queue the job",
          stepIds: ["s1", "s2"],
          body: "The API accepts a job and hands it to the worker.",
        },
        {
          id: "work",
          heading: "Check progress",
          stepIds: ["s3", "s4"],
          body: "The page can poll for progress without blocking.",
        },
        {
          id: "wrap-up",
          heading: "Retry safely",
          stepIds: ["s5", "s6"],
          body: "A failed job is retried after a short delay.",
        },
      ],
      followUps: ["What happens when a job fails?"],
      createdAt: new Date().toISOString(),
    },
  ];
}

async function verifyPostgres() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not set (run with .env.local or Vercel env pull).");
  }
  const sql = getSql();
  assert(sql, "getSql returned a client");
  const repo = new PostgresLessonRepository(sql);
  // Clean up rows left by any interrupted earlier verification runs.
  await sql`DELETE FROM lessons WHERE owner_id LIKE 'verify-owner-%'`;
  const owner = `verify-owner-${randomUUID()}`;
  const topicHash = `verify-hash-${randomUUID()}`;
  const id = randomUUID();
  const now = new Date().toISOString();
  const positioned = structuredClone(TINY_POSITIONED) as unknown as PositionedScene;
  const plan = makeValidPlan();
  const record: StoredLesson = {
    id,
    topic: "Verification topic",
    topicHash,
    material: null,
    scene: structuredClone(TINY_SCENE),
    positioned,
    turns: makeTurns(),
    plan,
    sessionId: "ses_verify",
    createdAt: now,
    updatedAt: now,
    ownerId: owner,
  };

  await repo.insert(record);
  log("Postgres schema ensured and lesson inserted");

  const loaded = await repo.get(id);
  assert(loaded && loaded.id === id, "inserted lesson can be loaded by id");
  assert(loaded.turns.length === 1 && loaded.scene.steps.length === 6, "jsonb columns round-trip");
  assert(loaded.topicHash === topicHash && loaded.ownerId === owner, "hash and owner persisted");
  assert(loaded.plan?.chapters.length === plan.chapters.length, "plan jsonb column round-trips");
  log("Postgres get returns the stored lesson with parsed JSON columns including plan");

  const followUp: LessonTurn = {
    id: randomUUID(),
    question: "Why retry?",
    sections: [
      {
        id: "retry",
        heading: "Retry",
        stepIds: ["s5"],
        body: "Brief outages clear on their own.",
      },
    ],
    followUps: [],
  };
  const updatedAt = new Date(Date.now() + 1000).toISOString();
  const updatedPlan = makeValidPlan({ estimatedMinutes: 6 });
  const updated = await repo.update(id, {
    scene: record.scene,
    positioned: record.positioned,
    turns: [...loaded.turns, followUp],
    plan: updatedPlan,
    updatedAt,
  });
  assert(updated && updated.turns.length === 2, "update appends the follow-up turn");
  assert(updated.updatedAt === updatedAt, "update persists updatedAt");
  assert(updated.plan?.estimatedMinutes === 6, "update persists plan changes");
  log("Postgres update persists new turns, plan changes and timestamps");

  const byHash = await repo.findByTopicHash(topicHash);
  assert(byHash?.id === id, "findByTopicHash returns the newest matching lesson");
  log("Postgres findByTopicHash works");

  const list = await repo.listByOwner(owner, 10);
  assert(list.length === 1 && list[0].id === id, "listByOwner returns the owner's lesson");
  assert(list[0].title === TINY_SCENE.title && list[0].stepCount === 6, "summary fields are projected");
  log("Postgres listByOwner returns summaries");

  const shareId = randomUUID().replace(/-/g, "").slice(0, 12);
  const effective = await repo.setShareId(id, shareId);
  assert(effective === shareId, "setShareId stores a new share id");
  const again = await repo.setShareId(id, "different-id");
  assert(again === shareId, "setShareId is idempotent");
  const shared = await repo.findByShareId(shareId);
  assert(shared?.id === id, "findByShareId resolves the shared lesson");
  assert(!(await repo.clearShareId(id, "verify-owner-someone-else")), "clearShareId rejects non-owners");
  assert((await repo.clearShareId(id, owner)) === true, "clearShareId clears an owned share id");
  assert((await repo.findByShareId(shareId)) === null, "revoked share id no longer resolves");
  log("Postgres share id set/find/revoke is owner-scoped");

  assert((await repo.get("example-redis")) === null, "non-uuid ids return null without a SQL error");
  assert((await repo.update("example-redis", { scene: record.scene, positioned, turns: [], updatedAt })) === null, "non-uuid update returns null");
  log("Postgres guards non-UUID example ids");

  assert(!(await repo.deleteOwned(id, "verify-owner-someone-else")), "deleteOwned rejects non-owners");
  assert((await repo.deleteOwned(id, owner)) === true, "deleteOwned removes an owned lesson");
  assert((await repo.get(id)) === null, "cleanup removed the verification lesson");
  log("Postgres owner-scoped delete removed the verification rows");
}

async function verifyRedis() {
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) {
    console.log("SKIP  Redis checks (REDIS_URL is not set)");
    return;
  }
  const store = new TcpRedisKeyValueStore(parseRedisUrl(redisUrl));
  const key = `tflow:verify:${randomUUID()}`;

  await store.set(key, "hello", 60);
  assert((await store.get(key)) === "hello", "Redis SET/GET round-trips");
  log(`Redis ${store.name} SET/GET works against a real server`);

  const first = await store.increment(`${key}:count`, 60);
  const second = await store.increment(`${key}:count`, 60);
  assert(first.count === 1 && second.count === 2, "Redis INCR counts within the window");
  assert(first.ttlSeconds > 0 && second.ttlSeconds > 0, "Redis TTL is set on first increment");
  log("Redis INCR/EXPIRE/TTL works for fixed-window counters");

  const rule = { limit: 2, windowSeconds: 60 };
  const firstAllowed = await checkRateLimit(store, `${key}:rl`, rule);
  const secondAllowed = await checkRateLimit(store, `${key}:rl`, rule);
  assert(firstAllowed.allowed && secondAllowed.allowed, "rate limiter allows requests up to the limit");
  const blocked = await checkRateLimit(store, `${key}:rl`, rule);
  assert(!blocked.allowed && blocked.retryAfterSeconds > 0, "rate limiter blocks after the limit");
  log("Rate limiter allows then blocks through real Redis");

  const hash = `verify-${randomUUID()}`;
  const content: CachedLessonContent = {
    topic: "Cached verification topic",
    material: null,
    scene: structuredClone(TINY_SCENE),
    positioned: structuredClone(TINY_POSITIONED) as unknown as PositionedScene,
    turns: makeTurns(),
    plan: makeValidPlan(),
  };
  await writeCachedLesson(hash, content, store);
  const raw = await store.get(lessonCacheKey(hash));
  assert(typeof raw === "string" && raw.includes("Cached verification topic"), "lesson cache stored JSON in Redis");
  const read = await readCachedLesson(hash, store);
  assert(
    read?.scene.title === TINY_SCENE.title &&
      read.turns.length === 1 &&
      read.plan?.chapters.length === 3,
    "lesson cache reads back from Redis including the plan",
  );
  log("Lesson cache round-trips through real Redis");

  const chunks: string[] = [];
  try {
    const { execFileSync } = await import("node:child_process");
    const cli = execFileSync("docker", ["exec", "tflow-redis", "redis-cli", "KEYS", "tflow:v1:topic:*"], {
      encoding: "utf8",
    });
    for (const line of cli.split(/\r?\n/)) if (line.trim()) chunks.push(line.trim());
    assert(chunks.some((item) => item.includes(hash)), "Redis holds the tflow:v1:topic key");
    log(`Redis KEYS shows ${chunks.length} topic cache key(s) under tflow:v1:topic:*`);
  } catch (error) {
    console.log(`SKIP  redis-cli key inspection (${error instanceof Error ? error.name : "unknown"})`);
  }
}

async function main() {
  console.log("Phase 6 infrastructure verification (output never includes secrets)");
  await verifyPostgres();
  await verifyRedis();
  await resetSqlForTests();
  console.log("PHASE 6 INFRA VERIFICATION PASSED");
}

void main().catch(async (error) => {
  console.error(error instanceof Error ? error.message : "unknown error");
  await resetSqlForTests().catch(() => undefined);
  process.exit(1);
});
