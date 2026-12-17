// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  MemoryLessonRepository,
  type StoredLesson,
} from "@/lib/lessons/store";
import type { PositionedScene } from "@/lib/scene/layout";
import { makeValidPlan } from "../fixtures/lesson-plan";
import { TINY_POSITIONED, TINY_SCENE } from "../fixtures/positioned-scene";

function record(overrides: Partial<StoredLesson> = {}): StoredLesson {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    topic: "Stored topic",
    topicHash: "hash-1",
    material: null,
    scene: structuredClone(TINY_SCENE),
    positioned: structuredClone(TINY_POSITIONED) as unknown as PositionedScene,
    turns: [],
    sessionId: "ses_1",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ownerId: "owner-a",
    shareId: null,
    plan: null,
    ...overrides,
  };
}

describe("MemoryLessonRepository plan, delete and share helpers", () => {
  it("stores, updates and preserves lesson plans and reports chapter counts", async () => {
    const repo = new MemoryLessonRepository();
    const plan = makeValidPlan();
    await repo.insert(record({ plan }));

    const loaded = await repo.get(record().id);
    expect(loaded?.plan?.chapters).toHaveLength(3);
    const summaries = await repo.listByOwner("owner-a", 10);
    expect(summaries[0].chapterCount).toBe(3);

    const withoutPlan = await repo.update(record().id, {
      scene: record().scene,
      positioned: record().positioned,
      turns: [],
      updatedAt: "2026-01-02T00:00:00.000Z",
    });
    expect(withoutPlan?.plan?.chapters).toHaveLength(3);

    const cleared = await repo.update(record().id, {
      scene: record().scene,
      positioned: record().positioned,
      turns: [],
      updatedAt: "2026-01-03T00:00:00.000Z",
      plan: null,
    });
    expect(cleared?.plan).toBeNull();
    const legacySummary = await repo.listByOwner("owner-a", 10);
    expect(legacySummary[0].chapterCount).toBe(0);
  });

  it("deletes and revokes shares only for the owning visitor", async () => {
    const repo = new MemoryLessonRepository();
    await repo.insert(record({ shareId: "share-a" }));

    expect(await repo.deleteOwned(record().id, "owner-b")).toBe(false);
    expect(await repo.clearShareId(record().id, "owner-b")).toBe(false);
    expect(await repo.get(record().id)).not.toBeNull();

    expect(await repo.clearShareId(record().id, "owner-a")).toBe(true);
    expect((await repo.get(record().id))?.shareId).toBeNull();

    expect(await repo.deleteOwned(record().id, "owner-a")).toBe(true);
    expect(await repo.get(record().id)).toBeNull();
    expect(await repo.deleteOwned(record().id, "owner-a")).toBe(false);
  });
});
