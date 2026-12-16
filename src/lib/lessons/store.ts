import type { PositionedScene } from "@/lib/scene/layout";
import type { Scene } from "@/lib/scene/schema";
import type { LessonTurn } from "./types";

export type StoredLesson = {
  id: string;
  topic: string;
  material: string | null;
  scene: Scene;
  positioned: PositionedScene;
  turns: LessonTurn[];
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
  updatedAt: string;
  sessionId?: string;
};

export interface LessonRepository {
  insert(lesson: StoredLesson): Promise<void>;
  get(id: string): Promise<StoredLesson | null>;
  update(id: string, patch: LessonUpdatePatch): Promise<StoredLesson | null>;
}

/**
 * In-memory repository used for local development and tests. Production can
 * swap in a database-backed repository behind the same interface.
 */
export class MemoryLessonRepository implements LessonRepository {
  private readonly lessons = new Map<string, StoredLesson>();

  async insert(lesson: StoredLesson): Promise<void> {
    if (this.lessons.has(lesson.id)) {
      throw new Error(`Lesson "${lesson.id}" already exists.`);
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
      ...(patch.sessionId ? { sessionId: patch.sessionId } : {}),
    };
    this.lessons.set(id, updated);
    return structuredClone(updated);
  }
}

type StoreGlobal = typeof globalThis & {
  __theaterLessonRepository?: LessonRepository;
};

/** Process-wide repository singleton. In-memory until a database is configured. */
export function getLessonRepository(): LessonRepository {
  const globalStore = globalThis as StoreGlobal;
  if (!globalStore.__theaterLessonRepository) {
    globalStore.__theaterLessonRepository = new MemoryLessonRepository();
  }
  return globalStore.__theaterLessonRepository;
}

/** Used by tests (and later by the deployment wiring) to replace the repository. */
export function setLessonRepository(repository: LessonRepository): void {
  (globalThis as StoreGlobal).__theaterLessonRepository = repository;
}
