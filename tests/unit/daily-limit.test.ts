// @vitest-environment node
import postgres from "postgres";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PostgresLessonRepository } from "@/lib/db/postgres-repository";
import { checkDailyAiLimit } from "@/lib/http/daily-limit";
import { MemoryLessonRepository } from "@/lib/lessons/store";

afterEach(() => vi.useRealTimers());

describe("checkDailyAiLimit", () => {
  it("allows requests up to the limit, stops the next one, and starts again the next day", async () => {
    vi.useFakeTimers({ now: new Date("2026-05-01T23:00:00Z") });
    const repository = new MemoryLessonRepository();
    expect(await checkDailyAiLimit(repository, {}, 2)).toBeNull();
    expect(await checkDailyAiLimit(repository, {}, 2)).toBeNull();
    const stopped = await checkDailyAiLimit(repository, { "Set-Cookie": "a=b" }, 2);
    expect(stopped?.status).toBe(429);
    expect(stopped?.headers.get("Retry-After")).toBe("3600");
    expect(stopped?.headers.get("Set-Cookie")).toBe("a=b");
    expect((await stopped?.json()).error.code).toBe("daily_limit");
    vi.setSystemTime(new Date("2026-05-02T00:00:01Z"));
    expect(await checkDailyAiLimit(repository, {}, 2)).toBeNull();
  });

  it("stops when the count cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    const repository = new MemoryLessonRepository();
    repository.countAiRequest = () => Promise.reject(new Error("offline"));
    expect((await checkDailyAiLimit(repository, {}))?.status).toBe(503);
  });

  it.skipIf(!process.env.TEST_DATABASE_URL)("counts every parallel request in PostgreSQL", async () => {
    const sql = postgres(process.env.TEST_DATABASE_URL!, { onnotice: () => {} });
    try {
      const repository = new PostgresLessonRepository(sql);
      const first = await repository.countAiRequest();
      const counts = await Promise.all(Array.from({ length: 20 }, () => repository.countAiRequest()));
      expect(counts.sort((a, b) => a - b)).toEqual(counts.map((_, index) => first + 1 + index));
    } finally {
      await sql.end();
    }
  });
});
