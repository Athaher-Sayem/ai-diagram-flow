import type { LessonRepository } from "@/lib/lessons/store";
import { positiveInt } from "./rate-limit";

/**
 * Caps new AI work by all visitors together, so a public site cannot run up the
 * AI bill. The count is in the database because the per-visitor limit is kept
 * per server when Redis is missing. Saved lessons do not count.
 * Returns a response when the request must stop.
 */
export async function checkDailyAiLimit(
  repository: LessonRepository,
  headers: Record<string, string>,
  limit = positiveInt(process.env.AI_DAILY_LIMIT, 100),
): Promise<Response | null> {
  let count: number;
  try {
    count = await repository.countAiRequest();
  } catch (error) {
    // Without a count, spending is unknown, so stop instead of continuing.
    console.error("[daily-limit] count failed:", error instanceof Error ? error.name : "unknown");
    return stop(503, "unavailable", "New lessons are not available right now. Please try again soon.", 60, headers);
  }
  if (count <= limit) return null;
  const secondsLeftToday = 86_400 - (Math.floor(Date.now() / 1000) % 86_400);
  return stop(
    429,
    "daily_limit",
    "Today's limit for new AI lessons is used up. Saved lessons and examples still work, and new lessons are possible again tomorrow.",
    secondsLeftToday,
    headers,
  );
}

function stop(
  status: number,
  code: string,
  message: string,
  retryAfterSeconds: number,
  headers: Record<string, string>,
): Response {
  return Response.json(
    { error: { code, message, retryAfterSeconds } },
    {
      status,
      headers: { "Retry-After": String(retryAfterSeconds), "Cache-Control": "no-store", ...headers },
    },
  );
}
