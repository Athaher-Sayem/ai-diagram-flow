import { getLessonRepository } from "@/lib/lessons/store";
import { isUuid } from "@/lib/lessons/visitor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * GET /api/lessons/:id
 * Returns a saved lesson (scene + written answer turns) to reopen it without
 * calling the AI again. Pasted material stays server-side.
 */
export async function GET(_request: Request, context: RouteContext): Promise<Response> {
  const { id } = await context.params;
  const headers = { "Cache-Control": "no-store" };

  if (!isUuid(id)) {
    return Response.json(
      { error: { code: "not_found", message: "This lesson was not found." } },
      { status: 404, headers },
    );
  }

  let stored;
  try {
    stored = await getLessonRepository().get(id);
  } catch (error) {
    console.error(
      "[lessons] could not load lesson:",
      error instanceof Error ? error.name : "unknown",
    );
    return Response.json(
      { error: { code: "load_failed", message: "Could not load this lesson right now." } },
      { status: 500, headers },
    );
  }

  if (!stored) {
    return Response.json(
      { error: { code: "not_found", message: "This lesson was not found." } },
      { status: 404, headers },
    );
  }

  return Response.json(
    {
      lesson: {
        id: stored.id,
        topic: stored.topic,
        positioned: stored.positioned,
        turns: stored.turns,
        isExample: false,
        saved: true,
        shareId: stored.shareId ?? null,
      },
    },
    { headers },
  );
}
