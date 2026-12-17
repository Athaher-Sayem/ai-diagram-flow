import { getKeyValueStore, type KeyValueStore } from "@/lib/cache";
import { validateLessonPlan, type LessonPlan } from "@/lib/lessons/plan";
import type { StoredLesson } from "@/lib/lessons/store";
import type { LessonTurn } from "@/lib/lessons/types";
import type { PositionedScene } from "@/lib/scene/layout";
import { sceneSchema } from "@/lib/scene/schema";
import { validateScene } from "@/lib/scene/validate";

export const LESSON_CACHE_TTL_SECONDS = 7 * 24 * 60 * 60;

export type CachedLessonContent = {
  topic: string;
  material: string | null;
  scene: PositionedScene["scene"];
  positioned: PositionedScene;
  turns: LessonTurn[];
  plan?: LessonPlan | null;
};

export function lessonCacheKey(topicHash: string): string {
  return `tflow:v1:topic:${topicHash}`;
}

/**
 * Builds cacheable content from a stored lesson. Only the initial answer turn
 * is kept so other visitors' follow-up questions never travel through the
 * shared topic cache.
 */
export function toCachedContent(lesson: StoredLesson): CachedLessonContent {
  const initialTurn = lesson.turns.find((turn) => turn.question === null) ?? lesson.turns[0];
  return {
    topic: lesson.topic,
    material: lesson.material,
    scene: structuredClone(lesson.scene),
    positioned: structuredClone(lesson.positioned),
    turns: initialTurn ? [structuredClone(initialTurn)] : [],
    plan: lesson.plan ? structuredClone(lesson.plan) : null,
  };
}

function isCachedLessonContent(value: unknown): value is CachedLessonContent {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<CachedLessonContent>;
  if (typeof candidate.topic !== "string") return false;
  if (candidate.material !== null && typeof candidate.material !== "string") return false;
  if (!Array.isArray(candidate.turns) || candidate.turns.length === 0) return false;
  if (!candidate.scene || typeof candidate.scene !== "object") return false;
  const positioned = candidate.positioned as Partial<PositionedScene> | undefined;
  if (!positioned || !Array.isArray(positioned.nodes) || !Array.isArray(positioned.edges)) {
    return false;
  }
  // Guard against a corrupted cache entry ever reaching the animation engine.
  const parsedScene = sceneSchema.safeParse(candidate.scene);
  if (!parsedScene.success) return false;
  if (!validateScene(parsedScene.data).success) return false;

  if (candidate.plan !== undefined && candidate.plan !== null) {
    const planCheck = validateLessonPlan(candidate.plan, { mode: "extension" });
    if (!planCheck.ok) return false;
  }
  return true;
}

export async function readCachedLesson(
  topicHash: string,
  store: KeyValueStore = getKeyValueStore(),
): Promise<CachedLessonContent | null> {
  try {
    const raw = await store.get(lessonCacheKey(topicHash));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isCachedLessonContent(parsed)) return null;
    return parsed;
  } catch (error) {
    console.error(
      "[cache] lesson cache read failed:",
      error instanceof Error ? error.name : "unknown",
    );
    return null;
  }
}

export async function writeCachedLesson(
  topicHash: string,
  content: CachedLessonContent,
  store: KeyValueStore = getKeyValueStore(),
): Promise<void> {
  try {
    await store.set(lessonCacheKey(topicHash), JSON.stringify(content), LESSON_CACHE_TTL_SECONDS);
  } catch (error) {
    console.error(
      "[cache] lesson cache write failed:",
      error instanceof Error ? error.name : "unknown",
    );
  }
}
