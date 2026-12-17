// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { GET as getHistory } from "@/app/api/history/route";
import { DELETE as deleteLesson, GET as getLesson } from "@/app/api/lessons/[id]/route";
import { DELETE as revokeShare, POST as createShare } from "@/app/api/lessons/[id]/share/route";
import { MemoryKeyValueStore, setKeyValueStore } from "@/lib/cache";
import { buildLegacyLessonPlan } from "@/lib/lessons/plan";
import {
  getLessonRepository,
  MemoryLessonRepository,
  setLessonRepository,
  type StoredLesson,
} from "@/lib/lessons/store";
import { VISITOR_COOKIE } from "@/lib/lessons/visitor";
import type { PositionedScene } from "@/lib/scene/layout";
import { makeValidPlan } from "../fixtures/lesson-plan";
import { TINY_POSITIONED, TINY_SCENE } from "../fixtures/positioned-scene";

const OWNER_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OWNER_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const LESSON_ID = "11111111-1111-4111-8111-111111111111";
const COOKIE_A = `${VISITOR_COOKIE}=${OWNER_A}`;
const COOKIE_B = `${VISITOR_COOKIE}=${OWNER_B}`;

function record(overrides: Partial<StoredLesson> = {}): StoredLesson {
  return {
    id: LESSON_ID,
    topic: "Stored topic",
    topicHash: "hash-1",
    material: "SECRET NOTES",
    scene: structuredClone(TINY_SCENE),
    positioned: structuredClone(TINY_POSITIONED) as unknown as PositionedScene,
    turns: [],
    plan: null,
    sessionId: "ses_1",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ownerId: OWNER_A,
    shareId: null,
    ...overrides,
  };
}

function params(id: string) {
  return { params: Promise.resolve({ id }) };
}

beforeEach(() => {
  setLessonRepository(new MemoryLessonRepository());
  setKeyValueStore(new MemoryKeyValueStore());
});

describe("lesson delete and share revoke routes", () => {
  it("returns the stored plan, or a synthesized legacy plan for old rows, on GET", async () => {
    const repo = getLessonRepository();
    await repo.insert(record());
    const legacyResponse = await getLesson(new Request(`http://localhost/api/lessons/${LESSON_ID}`), params(LESSON_ID));
    expect(legacyResponse.status).toBe(200);
    const legacyBody = (await legacyResponse.json()) as {
      lesson: { plan: { chapters: Array<{ id: string; checkpoint: unknown }> } };
    };
    expect(legacyBody.lesson.plan).toEqual(
      buildLegacyLessonPlan({ scene: TINY_SCENE, turns: [] }),
    );
    expect(legacyBody.lesson.plan.chapters.length).toBeGreaterThan(0);
    expect(JSON.stringify(legacyBody)).not.toContain("SECRET NOTES");

    const plan = makeValidPlan();
    await repo.insert(record({ id: "22222222-2222-4222-8222-222222222222", plan }));
    const withPlan = await getLesson(
      new Request("http://localhost/api/lessons/22222222-2222-4222-8222-222222222222"),
      params("22222222-2222-4222-8222-222222222222"),
    );
    const withPlanBody = (await withPlan.json()) as { lesson: { plan: unknown } };
    expect(withPlanBody.lesson.plan).toEqual(plan);
  });

  it("deletes a lesson only for its owning visitor cookie", async () => {
    await getLessonRepository().insert(record());

    const noCookie = await deleteLesson(
      new Request(`http://localhost/api/lessons/${LESSON_ID}`, { method: "DELETE" }),
      params(LESSON_ID),
    );
    expect(noCookie.status).toBe(404);
    expect(await getLessonRepository().get(LESSON_ID)).not.toBeNull();

    const otherOwner = await deleteLesson(
      new Request(`http://localhost/api/lessons/${LESSON_ID}`, {
        method: "DELETE",
        headers: { cookie: COOKIE_B },
      }),
      params(LESSON_ID),
    );
    expect(otherOwner.status).toBe(404);
    expect(await getLessonRepository().get(LESSON_ID)).not.toBeNull();

    const owner = await deleteLesson(
      new Request(`http://localhost/api/lessons/${LESSON_ID}`, {
        method: "DELETE",
        headers: { cookie: COOKIE_A },
      }),
      params(LESSON_ID),
    );
    expect(owner.status).toBe(204);
    expect(await getLessonRepository().get(LESSON_ID)).toBeNull();

    const again = await deleteLesson(
      new Request(`http://localhost/api/lessons/${LESSON_ID}`, {
        method: "DELETE",
        headers: { cookie: COOKIE_A },
      }),
      params(LESSON_ID),
    );
    expect(again.status).toBe(404);
    expect((await deleteLesson(new Request("http://localhost/x", { method: "DELETE" }), params("example-redis"))).status).toBe(404);
  });

  it("revokes a share link for the owner and allows creating a fresh one", async () => {
    await getLessonRepository().insert(record());
    const created = await createShare(
      new Request(`http://localhost/api/lessons/${LESSON_ID}/share`, { method: "POST" }),
      params(LESSON_ID),
    );
    const { shareId } = (await created.json()) as { shareId: string };
    expect(await getLessonRepository().findByShareId(shareId)).not.toBeNull();

    const stranger = await revokeShare(
      new Request(`http://localhost/api/lessons/${LESSON_ID}/share`, {
        method: "DELETE",
        headers: { cookie: COOKIE_B },
      }),
      params(LESSON_ID),
    );
    expect(stranger.status).toBe(404);
    expect(await getLessonRepository().findByShareId(shareId)).not.toBeNull();

    const noCookie = await revokeShare(
      new Request(`http://localhost/api/lessons/${LESSON_ID}/share`, { method: "DELETE" }),
      params(LESSON_ID),
    );
    expect(noCookie.status).toBe(404);
    expect(await getLessonRepository().findByShareId(shareId)).not.toBeNull();

    const revoked = await revokeShare(
      new Request(`http://localhost/api/lessons/${LESSON_ID}/share`, {
        method: "DELETE",
        headers: { cookie: COOKIE_A },
      }),
      params(LESSON_ID),
    );
    expect(revoked.status).toBe(204);
    expect(await getLessonRepository().findByShareId(shareId)).toBeNull();
    expect((await getLessonRepository().get(LESSON_ID))?.shareId).toBeNull();

    const recreated = await createShare(
      new Request(`http://localhost/api/lessons/${LESSON_ID}/share`, { method: "POST" }),
      params(LESSON_ID),
    );
    const recreatedBody = (await recreated.json()) as { shareId: string };
    expect(recreatedBody.shareId).toMatch(/^[A-Za-z0-9_-]{12}$/);
    expect(recreatedBody.shareId).not.toBe(shareId);
    expect((await revokeShare(new Request("http://localhost/x", { method: "DELETE" }), params("example-redis"))).status).toBe(404);
  });

  it("reports chapterCount in history after plans exist", async () => {
    const plan = makeValidPlan();
    await getLessonRepository().insert(record({ plan }));
    const response = await getHistory(
      new Request("http://localhost/api/history", { headers: { cookie: COOKIE_A } }),
    );
    const body = (await response.json()) as {
      entries: Array<{ id: string; chapterCount: number; shareId: string | null }>;
    };
    expect(body.entries[0]).toMatchObject({
      id: LESSON_ID,
      chapterCount: 3,
      shareId: null,
    });
  });
});
