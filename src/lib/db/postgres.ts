import postgres from "postgres";

export type Sql = ReturnType<typeof postgres>;

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS lessons (
    id uuid PRIMARY KEY,
    topic text NOT NULL,
    topic_hash text,
    material text,
    scene jsonb NOT NULL,
    positioned jsonb NOT NULL,
    turns jsonb NOT NULL DEFAULT '[]'::jsonb,
    session_id text NOT NULL,
    owner_id text,
    source_example_id text,
    share_id text UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE lessons ADD COLUMN IF NOT EXISTS plan jsonb`,
  `CREATE INDEX IF NOT EXISTS lessons_owner_updated_idx ON lessons (owner_id, updated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS lessons_topic_hash_updated_idx ON lessons (topic_hash, updated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS lessons_share_id_idx ON lessons (share_id)`,
  `CREATE TABLE IF NOT EXISTS ai_usage (
    day date PRIMARY KEY,
    requests integer NOT NULL
  )`,
];

type DbGlobal = typeof globalThis & {
  __theaterSqlClient?: Sql;
  __theaterSqlSchemaPromise?: Promise<void>;
};

/**
 * Server-only singleton Postgres client (postgres.js). Uses DATABASE_URL from
 * the environment; returns null when no database is configured. `prepare: false`
 * keeps it compatible with Neon's pooled (PgBouncer) connections.
 */
export function getSql(): Sql | null {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  const globalDb = globalThis as DbGlobal;
  if (!globalDb.__theaterSqlClient) {
    globalDb.__theaterSqlClient = postgres(url, {
      prepare: false,
      max: 3,
      idle_timeout: 20,
      connect_timeout: 15,
      onnotice: () => undefined,
    });
  }
  return globalDb.__theaterSqlClient;
}

/** Creates tables and indexes once per process. Safe to call concurrently. */
export async function ensureSchema(sql: Sql): Promise<void> {
  const globalDb = globalThis as DbGlobal;
  if (!globalDb.__theaterSqlSchemaPromise) {
    globalDb.__theaterSqlSchemaPromise = (async () => {
      for (const statement of SCHEMA_STATEMENTS) {
        await sql.unsafe(statement);
      }
    })().catch((error: unknown) => {
      // Let the next caller retry if the first attempt failed (e.g. network blip).
      globalDb.__theaterSqlSchemaPromise = undefined;
      throw error;
    });
  }
  return globalDb.__theaterSqlSchemaPromise;
}

/** Test helper: forget the cached client/schema so a new URL is picked up. */
export async function resetSqlForTests(): Promise<void> {
  const globalDb = globalThis as DbGlobal;
  const client = globalDb.__theaterSqlClient;
  globalDb.__theaterSqlClient = undefined;
  globalDb.__theaterSqlSchemaPromise = undefined;
  if (client) await client.end({ timeout: 2 }).catch(() => undefined);
}
