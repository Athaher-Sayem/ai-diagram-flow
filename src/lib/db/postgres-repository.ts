import type { PositionedScene } from "@/lib/scene/layout";
import type { Scene } from "@/lib/scene/schema";
import type { LessonPlan } from "@/lib/lessons/plan";
import type { LessonTurn } from "@/lib/lessons/types";
import type {
  LessonRepository,
  LessonSummary,
  LessonUpdatePatch,
  StoredLesson,
} from "@/lib/lessons/store";
import { ensureSchema, type Sql } from "./postgres";

// Stored lessons always use UUID ids; example ids (e.g. "example-redis") are
// not UUIDs and must not be sent to a uuid column.
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type LessonRow = {
  id: string;
  topic: string;
  topic_hash: string | null;
  material: string | null;
  scene: unknown;
  positioned: unknown;
  turns: unknown;
  plan?: unknown;
  session_id: string;
  owner_id: string | null;
  source_example_id: string | null;
  share_id: string | null;
  created_at: Date | string;
  updated_at: Date | string;
};

type SummaryRow = {
  id: string;
  topic: string;
  title: string | null;
  template: string | null;
  step_count: number | string | null;
  chapter_count?: number | string | null;
  updated_at: Date | string;
  share_id: string | null;
};

function parseJsonColumn<T>(value: unknown): T {
  if (typeof value === "string") return JSON.parse(value) as T;
  return value as T;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function rowToLesson(row: LessonRow): StoredLesson {
  return {
    id: row.id,
    topic: row.topic,
    topicHash: row.topic_hash,
    material: row.material,
    scene: parseJsonColumn<Scene>(row.scene),
    positioned: parseJsonColumn<PositionedScene>(row.positioned),
    turns: parseJsonColumn<LessonTurn[]>(row.turns),
    plan: row.plan == null ? null : parseJsonColumn<LessonPlan>(row.plan),
    sessionId: row.session_id,
    ownerId: row.owner_id,
    sourceExampleId: row.source_example_id,
    shareId: row.share_id,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

/** PostgreSQL-backed lesson store used when DATABASE_URL is configured. */
export class PostgresLessonRepository implements LessonRepository {
  private readonly sql: Sql;
  private readonly ready: Promise<void>;

  constructor(sql: Sql) {
    this.sql = sql;
    this.ready = ensureSchema(sql);
  }

  async countAiRequest(): Promise<number> {
    await this.ready;
    const rows = await this.sql<Array<{ requests: number }>>`
      INSERT INTO ai_usage (day, requests)
      VALUES ((now() AT TIME ZONE 'utc')::date, 1)
      ON CONFLICT (day) DO UPDATE SET requests = ai_usage.requests + 1
      RETURNING requests
    `;
    return rows[0].requests;
  }

  async insert(lesson: StoredLesson): Promise<void> {
    await this.ready;
    await this.sql`
      INSERT INTO lessons (
        id, topic, topic_hash, material, scene, positioned, turns, session_id,
        owner_id, source_example_id, share_id, created_at, updated_at, plan
      ) VALUES (
        ${lesson.id}, ${lesson.topic}, ${lesson.topicHash ?? null}, ${lesson.material},
        ${this.sql.json(lesson.scene as never)}, ${this.sql.json(lesson.positioned as never)},
        ${this.sql.json(lesson.turns as never)}, ${lesson.sessionId},
        ${lesson.ownerId ?? null}, ${lesson.sourceExampleId ?? null}, ${lesson.shareId ?? null},
        ${lesson.createdAt}::timestamptz, ${lesson.updatedAt}::timestamptz,
        ${lesson.plan ? this.sql.json(lesson.plan as never) : null}
      )
    `;
  }

  async get(id: string): Promise<StoredLesson | null> {
    if (!UUID_PATTERN.test(id)) return null;
    await this.ready;
    const rows = await this.sql<LessonRow[]>`SELECT * FROM lessons WHERE id = ${id} LIMIT 1`;
    return rows[0] ? rowToLesson(rows[0]) : null;
  }

  async update(id: string, patch: LessonUpdatePatch): Promise<StoredLesson | null> {
    if (!UUID_PATTERN.test(id)) return null;
    await this.ready;
    const hasPlan = Object.prototype.hasOwnProperty.call(patch, "plan");
    const rows = hasPlan
      ? await this.sql<LessonRow[]>`
          UPDATE lessons SET
            scene = ${this.sql.json(patch.scene as never)},
            plan = ${patch.plan ? this.sql.json(patch.plan as never) : null},
            positioned = ${this.sql.json(patch.positioned as never)},
            turns = ${this.sql.json(patch.turns as never)},
            updated_at = ${patch.updatedAt}::timestamptz,
            session_id = COALESCE(${patch.sessionId ?? null}, session_id)
          WHERE id = ${id}
          RETURNING *
        `
      : await this.sql<LessonRow[]>`
          UPDATE lessons SET
            scene = ${this.sql.json(patch.scene as never)},
            positioned = ${this.sql.json(patch.positioned as never)},
            turns = ${this.sql.json(patch.turns as never)},
            updated_at = ${patch.updatedAt}::timestamptz,
            session_id = COALESCE(${patch.sessionId ?? null}, session_id)
          WHERE id = ${id}
          RETURNING *
        `;
    return rows[0] ? rowToLesson(rows[0]) : null;
  }

  async listByOwner(ownerId: string, limit: number): Promise<LessonSummary[]> {
    await this.ready;
    const safeLimit = Math.max(1, Math.min(100, Math.trunc(limit)));
    const rows = await this.sql<SummaryRow[]>`
      SELECT
        id,
        topic,
        scene->>'title' AS title,
        scene->>'template' AS template,
        COALESCE(jsonb_array_length(scene->'steps'), 0)::int AS step_count,
        COALESCE(jsonb_array_length(plan->'chapters'), 0)::int AS chapter_count,
        updated_at,
        share_id
      FROM lessons
      WHERE owner_id = ${ownerId}
      ORDER BY updated_at DESC
      LIMIT ${safeLimit}
    `;
    return rows.map((row) => ({
      id: row.id,
      topic: row.topic,
      title: row.title ?? row.topic,
      template: row.template ?? "scene",
      stepCount: Number(row.step_count ?? 0),
      chapterCount: Number(row.chapter_count ?? 0),
      updatedAt: toIso(row.updated_at),
      shareId: row.share_id,
    }));
  }

  async findByTopicHash(topicHash: string): Promise<StoredLesson | null> {
    await this.ready;
    const rows = await this.sql<LessonRow[]>`
      SELECT * FROM lessons
      WHERE topic_hash = ${topicHash}
      ORDER BY updated_at DESC
      LIMIT 1
    `;
    return rows[0] ? rowToLesson(rows[0]) : null;
  }

  async findByShareId(shareId: string): Promise<StoredLesson | null> {
    await this.ready;
    const rows = await this.sql<LessonRow[]>`
      SELECT * FROM lessons WHERE share_id = ${shareId} LIMIT 1
    `;
    return rows[0] ? rowToLesson(rows[0]) : null;
  }

  async setShareId(id: string, shareId: string): Promise<string | null> {
    if (!UUID_PATTERN.test(id)) return null;
    await this.ready;
    const rows = await this.sql<Array<{ share_id: string | null }>>`
      UPDATE lessons
      SET share_id = COALESCE(share_id, ${shareId})
      WHERE id = ${id}
      RETURNING share_id
    `;
    return rows[0]?.share_id ?? null;
  }

  async deleteOwned(id: string, ownerId: string): Promise<boolean> {
    if (!UUID_PATTERN.test(id)) return false;
    await this.ready;
    const rows = await this.sql<Array<{ id: string }>>`
      DELETE FROM lessons
      WHERE id = ${id} AND owner_id = ${ownerId}
      RETURNING id
    `;
    return rows.length > 0;
  }

  async clearShareId(id: string, ownerId: string): Promise<boolean> {
    if (!UUID_PATTERN.test(id)) return false;
    await this.ready;
    const rows = await this.sql<Array<{ id: string }>>`
      UPDATE lessons
      SET share_id = NULL
      WHERE id = ${id} AND owner_id = ${ownerId}
      RETURNING id
    `;
    return rows.length > 0;
  }
}
