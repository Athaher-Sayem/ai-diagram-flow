import { getSql } from "@/lib/db/postgres";
import { PostgresLessonRepository } from "@/lib/db/postgres-repository";
import type { PositionedScene } from "@/lib/scene/layout";
import type { Scene } from "@/lib/scene/schema";
import type { LessonPlan } from "./plan";
import type { LessonTurn } from "./types";

export type StoredLesson = {
  id: string;
  topic: string;
  /** Normalized-input hash used to serve repeated topics without an AI call. */
  topicHash?: string | null;
  material: string | null;
  scene: Scene;
  positioned: PositionedScene;
  turns: LessonTurn[];
  plan?: LessonPlan | null;
  sessionId: string;
  createdAt: string;
  updatedAt: string;
  shareId?: string | null;
  ownerId?: string | null;
  sourceExampleId?: string | null;
};

export type LessonUpdatePatch = {
  scene: Scene;
  positioned: PositionedScene;
  turns: LessonTurn[];
  /** When the property is present it overwrites the stored plan; omitted preserves it. */
  plan?: LessonPlan | null;
  updatedAt: string;
  sessionId?: string;
};

export type LessonSummary = {
  id: string;
  topic: string;
  title: string;
  template: string;
  stepCount: number;
  chapterCount: number;
  updatedAt: string;
  shareId: string | null;
};

export interface LessonRepository {
  insert(lesson: StoredLesson): Promise<void>;
  get(id: string): Promise<StoredLesson | null>;
  update(id: string, patch: LessonUpdatePatch): Promise<StoredLesson | null>;
  listByOwner(ownerId: string, limit: number): Promise<LessonSummary[]>;
  findByTopicHash(topicHash: string): Promise<StoredLesson | null>;
  findByShareId(shareId: string): Promise<StoredLesson | null>;
  /** Sets a share id if the lesson has none yet; returns the effective share id. */
  setShareId(id: string, shareId: string): Promise<string | null>;
  /** Deletes a lesson only when it belongs to the given visitor. */
  deleteOwned(id: string, ownerId: string): Promise<boolean>;
  /** Clears the public share id only when the lesson belongs to the given visitor. */
  clearShareId(id: string, ownerId: string): Promise<boolean>;
  /** Adds one to today's (UTC) count of AI requests by all visitors; returns the new count. */
  countAiRequest(): Promise<number>;
}

function summarize(lesson: StoredLesson): LessonSummary {
  return {
    id: lesson.id,
    topic: lesson.topic,
    title: lesson.scene.title,
    template: lesson.scene.template,
    stepCount: lesson.scene.steps.length,
    chapterCount: lesson.plan?.chapters.length ?? 0,
    updatedAt: lesson.updatedAt,
    shareId: lesson.shareId ?? null,
  };
}

/**
 * In-memory repository used for tests and local runs without DATABASE_URL.
 * Production swaps in PostgresLessonRepository behind the same interface.
 */
export class MemoryLessonRepository implements LessonRepository {
  private readonly lessons = new Map<string, StoredLesson>();
  private aiRequests = { day: "", count: 0 };

  async countAiRequest(): Promise<number> {
    const day = new Date().toISOString().slice(0, 10);
    if (this.aiRequests.day !== day) this.aiRequests = { day, count: 0 };
    this.aiRequests.count += 1;
    return this.aiRequests.count;
  }

  async insert(lesson: StoredLesson): Promise<void> {
    if (this.lessons.has(lesson.id)) {
      throw new Error(`Lesson "${lesson.id}" already exists.`);
    }
    for (const existing of this.lessons.values()) {
      if (lesson.shareId && existing.shareId === lesson.shareId) {
        throw new Error("Share id already exists.");
      }
    }
    this.lessons.set(lesson.id, structuredClone(lesson));
  }

  async get(id: string): Promise<StoredLesson | null> {
    const lesson = this.lessons.get(id);
    return lesson ? structuredClone(lesson) : null;
  }

  async update(id: string, patch: LessonUpdatePatch): Promise<StoredLesson | null> {
    const existing = this.lessons.get(id);
    if (!existing) return null;
    const updated: StoredLesson = {
      ...existing,
      scene: structuredClone(patch.scene),
      positioned: structuredClone(patch.positioned),
      turns: structuredClone(patch.turns),
      updatedAt: patch.updatedAt,
      ...(Object.prototype.hasOwnProperty.call(patch, "plan")
        ? { plan: patch.plan ? structuredClone(patch.plan) : patch.plan }
        : {}),
      ...(patch.sessionId ? { sessionId: patch.sessionId } : {}),
    };
    this.lessons.set(id, updated);
    return structuredClone(updated);
  }

  async listByOwner(ownerId: string, limit: number): Promise<LessonSummary[]> {
    const safeLimit = Math.max(1, Math.trunc(limit));
    return Array.from(this.lessons.values())
      .filter((lesson) => lesson.ownerId === ownerId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, safeLimit)
      .map(summarize);
  }

  async findByTopicHash(topicHash: string): Promise<StoredLesson | null> {
    let best: StoredLesson | null = null;
    for (const lesson of this.lessons.values()) {
      if (lesson.topicHash !== topicHash) continue;
      if (!best || lesson.updatedAt.localeCompare(best.updatedAt) > 0) best = lesson;
    }
    return best ? structuredClone(best) : null;
  }

  async findByShareId(shareId: string): Promise<StoredLesson | null> {
    for (const lesson of this.lessons.values()) {
      if (lesson.shareId === shareId) return structuredClone(lesson);
    }
    return null;
  }

  async setShareId(id: string, shareId: string): Promise<string | null> {
    const existing = this.lessons.get(id);
    if (!existing) return null;
    if (existing.shareId) return existing.shareId;
    for (const other of this.lessons.values()) {
      if (other.id !== id && other.shareId === shareId) {
        throw new Error("Share id already exists.");
      }
    }
    const updated: StoredLesson = { ...existing, shareId };
    this.lessons.set(id, updated);
    return shareId;
  }

  async deleteOwned(id: string, ownerId: string): Promise<boolean> {
    const existing = this.lessons.get(id);
    if (!existing || existing.ownerId !== ownerId) return false;
    this.lessons.delete(id);
    return true;
  }

  async clearShareId(id: string, ownerId: string): Promise<boolean> {
    const existing = this.lessons.get(id);
    if (!existing || existing.ownerId !== ownerId) return false;
    this.lessons.set(id, { ...existing, shareId: null });
    return true;
  }
}

type StoreGlobal = typeof globalThis & {
  __theaterLessonRepository?: LessonRepository;
};

function createDefaultRepository(): LessonRepository {
  const sql = getSql();
  return sql ? new PostgresLessonRepository(sql) : new MemoryLessonRepository();
}

/** Process-wide repository singleton: Postgres when DATABASE_URL is set, else memory. */
export function getLessonRepository(): LessonRepository {
  const globalStore = globalThis as StoreGlobal;
  const existing = globalStore.__theaterLessonRepository;
  // Recreate if missing or if a hot reload left an outdated implementation behind.
  if (existing && typeof existing.listByOwner === "function") return existing;
  const repository = createDefaultRepository();
  globalStore.__theaterLessonRepository = repository;
  return repository;
}

/** Used by tests to replace the repository with an isolated in-memory instance. */
export function setLessonRepository(repository: LessonRepository): void {
  (globalThis as StoreGlobal).__theaterLessonRepository = repository;
}
