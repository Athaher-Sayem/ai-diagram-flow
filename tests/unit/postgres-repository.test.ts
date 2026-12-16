// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getSql, resetSqlForTests, type Sql } from "@/lib/db/postgres";
import { PostgresLessonRepository } from "@/lib/db/postgres-repository";
import type { StoredLesson } from "@/lib/lessons/store";
import type { PositionedScene } from "@/lib/scene/layout";
import { TINY_POSITIONED, TINY_SCENE } from "../fixtures/positioned-scene";

type RecordedCall = { kind: "query" | "unsafe"; text: string; values: unknown[] };

function fakeSql() {
  const calls: RecordedCall[] = [];
  const state = {
    lessonRows: [] as unknown[],
    summaryRows: [] as unknown[],
    shareRows: [] as Array<{ share_id: string | null }>,
    failNextUnsafe: false,
  };

  const sql = ((strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join(" ").replace(/\s+/g, " ").trim();
    calls.push({ kind: "query", text, values });
    if (text.startsWith("INSERT INTO lessons")) return Promise.resolve([]);
    if (text.startsWith("SELECT * FROM lessons WHERE id")) return Promise.resolve(state.lessonRows);
    if (text.startsWith("UPDATE lessons SET scene")) return Promise.resolve(state.lessonRows);
    if (text.includes("SELECT id, topic")) return Promise.resolve(state.summaryRows);
    if (text.includes("WHERE topic_hash")) return Promise.resolve(state.lessonRows);
    if (text.includes("WHERE share_id")) return Promise.resolve(state.lessonRows);
    if (text.includes("SET share_id = COALESCE")) return Promise.resolve(state.shareRows);
    return Promise.resolve([]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  }) as any;

  sql.json = (value: unknown) => ({ __jsonb: value });
  sql.unsafe = async (statement: string) => {
    calls.push({ kind: "unsafe", text: statement, values: [] });
    if (state.failNextUnsafe) {
      state.failNextUnsafe = false;
      throw new Error("schema failed");
    }
    return [];
  };
  sql.end = async () => true;

  return {
    sql: sql as Sql,
    calls,
    state,
    queries: (prefix: string) => calls.filter((call) => call.kind === "query" && call.text.startsWith(prefix)),
    unsafeCalls: () => calls.filter((call) => call.kind === "unsafe"),
  };
}

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    topic: "How a tiny test queue works",
    topic_hash: "hash-1",
    material: "notes",
    scene: JSON.stringify(TINY_SCENE),
    positioned: JSON.stringify(TINY_POSITIONED),
    turns: JSON.stringify([
      {
        id: "turn-1",
        question: null,
        sections: [{ id: "intro", heading: "Intro", stepIds: ["s1"], body: "Body" }],
        followUps: [],
      },
    ]),
    session_id: "ses_1",
    owner_id: "owner-1",
    source_example_id: null,
    share_id: "share-1",
    created_at: "2026-01-01T00:00:00+00:00",
    updated_at: new Date("2026-01-02T00:00:00.000Z"),
    ...overrides,
  };
}

function record(): StoredLesson {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    topic: "How a tiny test queue works",
    topicHash: "hash-1",
    material: null,
    scene: structuredClone(TINY_SCENE),
    positioned: structuredClone(TINY_POSITIONED) as unknown as PositionedScene,
    turns: [
      {
        id: "turn-1",
        question: null,
        sections: [{ id: "intro", heading: "Intro", stepIds: ["s1"], body: "Body" }],
        followUps: [],
      },
    ],
    sessionId: "ses_1",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ownerId: "owner-1",
  };
}

beforeEach(async () => {
  await resetSqlForTests();
});

afterEach(async () => {
  await resetSqlForTests();
});

describe("PostgresLessonRepository", () => {
  it("creates the schema once per process and retries after a failed attempt", async () => {
    const fake = fakeSql();
    fake.state.failNextUnsafe = true;
    const failing = new PostgresLessonRepository(fake.sql);
    await expect(failing.insert(record())).rejects.toThrow("schema failed");
    expect(fake.unsafeCalls()).toHaveLength(1);

    const repo = new PostgresLessonRepository(fake.sql);
    await repo.insert(record());
    expect(fake.unsafeCalls()).toHaveLength(5);
    expect(fake.unsafeCalls().map((call) => call.text.split(" ")[0])).toContain("CREATE");

    // A third instance reuses the already-created schema.
    const again = new PostgresLessonRepository(fake.sql);
    await again.insert(record());
    expect(fake.unsafeCalls()).toHaveLength(5);
  });

  it("inserts JSON columns through sql.json and keeps null optional fields", async () => {
    const fake = fakeSql();
    const repo = new PostgresLessonRepository(fake.sql);
    const lesson = record();
    delete lesson.topicHash;
    delete lesson.ownerId;
    await repo.insert(lesson);

    const [insert] = fake.queries("INSERT INTO lessons");
    expect(insert.text).toContain("INSERT INTO lessons");
    expect(insert.values).toContain(lesson.id);
    const jsonParams = insert.values.filter(
      (value): value is { __jsonb: unknown } =>
        Boolean(value) && typeof value === "object" && "__jsonb" in (value as object),
    );
    expect(jsonParams).toHaveLength(3);
    expect(jsonParams[0].__jsonb).toEqual(TINY_SCENE);
    expect(jsonParams[1].__jsonb).toEqual(TINY_POSITIONED);
    expect(jsonParams[2].__jsonb).toEqual(lesson.turns);
    expect(insert.values).toContain(null);
  });

  it("maps rows with JSON-string columns and both Date and string timestamps", async () => {
    const fake = fakeSql();
    fake.state.lessonRows = [row()];
    const repo = new PostgresLessonRepository(fake.sql);

    const loaded = await repo.get("11111111-1111-4111-8111-111111111111");
    expect(loaded).not.toBeNull();
    expect(loaded?.scene.title).toBe(TINY_SCENE.title);
    expect(loaded?.positioned.nodes).toHaveLength(2);
    expect(loaded?.turns[0].sections[0].id).toBe("intro");
    expect(loaded?.createdAt).toBe("2026-01-01T00:00:00.000Z");
    expect(loaded?.updatedAt).toBe("2026-01-02T00:00:00.000Z");
    expect(loaded?.ownerId).toBe("owner-1");
    expect(loaded?.shareId).toBe("share-1");
    expect(loaded?.topicHash).toBe("hash-1");

    // Already-parsed JSON objects also work.
    fake.state.lessonRows = [
      row({
        scene: structuredClone(TINY_SCENE),
        positioned: structuredClone(TINY_POSITIONED),
        turns: loaded!.turns,
        owner_id: null,
        share_id: null,
        source_example_id: "example-redis",
      }),
    ];
    const parsed = await repo.get("11111111-1111-4111-8111-111111111111");
    expect(parsed?.scene.title).toBe(TINY_SCENE.title);
    expect(parsed?.ownerId).toBeNull();
    expect(parsed?.shareId).toBeNull();
    expect(parsed?.sourceExampleId).toBe("example-redis");

    fake.state.lessonRows = [];
    expect(await repo.get("22222222-2222-4222-8222-222222222222")).toBeNull();
  });

  it("never sends non-UUID ids to the uuid column", async () => {
    const fake = fakeSql();
    const repo = new PostgresLessonRepository(fake.sql);
    await repo.insert(record());
    const before = fake.calls.length;

    expect(await repo.get("example-redis")).toBeNull();
    expect(
      await repo.update("example-redis", {
        scene: record().scene,
        positioned: record().positioned,
        turns: record().turns,
        updatedAt: "2026-01-02T00:00:00.000Z",
      }),
    ).toBeNull();
    expect(await repo.setShareId("example-redis", "abc")).toBeNull();
    expect(fake.calls.length).toBe(before);
  });

  it("updates scene, positioned, turns and timestamps and reports missing rows", async () => {
    const fake = fakeSql();
    const repo = new PostgresLessonRepository(fake.sql);
    const updated = record();
    fake.state.lessonRows = [row({ updated_at: "2026-02-01T00:00:00.000Z" })];

    const result = await repo.update(updated.id, {
      scene: updated.scene,
      positioned: updated.positioned,
      turns: updated.turns,
      updatedAt: "2026-02-01T00:00:00.000Z",
      sessionId: "ses_2",
    });
    expect(result?.updatedAt).toBe("2026-02-01T00:00:00.000Z");
    const [update] = fake.queries("UPDATE lessons SET scene");
    expect(update.values).toContain("ses_2");
    expect(update.values).toContain("2026-02-01T00:00:00.000Z");

    fake.state.lessonRows = [];
    expect(
      await repo.update(updated.id, {
        scene: updated.scene,
        positioned: updated.positioned,
        turns: updated.turns,
        updatedAt: "2026-02-01T00:00:00.000Z",
      }),
    ).toBeNull();
  });

  it("projects owner summaries and clamps the limit", async () => {
    const fake = fakeSql();
    fake.state.summaryRows = [
      {
        id: record().id,
        topic: "How a tiny test queue works",
        title: null,
        template: "architecture",
        step_count: "6",
        updated_at: new Date("2026-01-05T00:00:00.000Z"),
        share_id: null,
      },
      {
        id: "22222222-2222-4222-8222-222222222222",
        topic: "Another",
        title: "Another title",
        template: null,
        step_count: null,
        updated_at: "2026-01-04T00:00:00.000Z",
        share_id: "share-x",
      },
    ];
    const repo = new PostgresLessonRepository(fake.sql);

    const list = await repo.listByOwner("owner-1", 500);
    expect(list).toEqual([
      {
        id: record().id,
        topic: "How a tiny test queue works",
        title: "How a tiny test queue works",
        template: "architecture",
        stepCount: 6,
        updatedAt: "2026-01-05T00:00:00.000Z",
        shareId: null,
      },
      {
        id: "22222222-2222-4222-8222-222222222222",
        topic: "Another",
        title: "Another title",
        template: "scene",
        stepCount: 0,
        updatedAt: "2026-01-04T00:00:00.000Z",
        shareId: "share-x",
      },
    ]);
    const [query] = fake.queries("SELECT id, topic");
    expect(query.values).toEqual(["owner-1", 100]);

    await repo.listByOwner("owner-1", -5);
    expect(fake.queries("SELECT id, topic")[1].values).toEqual(["owner-1", 1]);
  });

  it("finds lessons by topic hash and share id and sets share ids idempotently", async () => {
    const fake = fakeSql();
    fake.state.lessonRows = [row()];
    const repo = new PostgresLessonRepository(fake.sql);

    expect((await repo.findByTopicHash("hash-1"))?.id).toBe(record().id);
    expect((await repo.findByShareId("share-1"))?.shareId).toBe("share-1");

    fake.state.shareRows = [{ share_id: "share-1" }];
    expect(await repo.setShareId(record().id, "candidate")).toBe("share-1");
    const [shareQuery] = fake.queries("UPDATE lessons SET share_id");
    expect(shareQuery.values).toEqual(["candidate", record().id]);

    fake.state.lessonRows = [];
    fake.state.shareRows = [];
    expect(await repo.findByTopicHash("missing")).toBeNull();
    expect(await repo.findByShareId("missing")).toBeNull();
    expect(await repo.setShareId(record().id, "candidate")).toBeNull();
  });

  it("getSql returns null when DATABASE_URL is not configured", () => {
    const backup = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    try {
      expect(getSql()).toBeNull();
    } finally {
      if (backup !== undefined) process.env.DATABASE_URL = backup;
    }
  });

  it("getSql caches one client per process and resetSqlForTests clears it", async () => {
    const backup = process.env.DATABASE_URL;
    process.env.DATABASE_URL = "postgres://user:pass@127.0.0.1:1/testdb";
    try {
      const first = getSql();
      expect(first).not.toBeNull();
      expect(getSql()).toBe(first);
      await resetSqlForTests();
      const second = getSql();
      expect(second).not.toBeNull();
      expect(second).not.toBe(first);
    } finally {
      await resetSqlForTests();
      if (backup === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = backup;
    }
  });
});
