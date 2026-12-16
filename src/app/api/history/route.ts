import { getLessonRepository } from "@/lib/lessons/store";
import { resolveVisitor, visitorCookieHeader } from "@/lib/lessons/visitor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/history
 * Lists saved lessons for the anonymous visitor cookie (newest first).
 */
export async function GET(request: Request): Promise<Response> {
  const visitor = resolveVisitor(request);
  const headers = {
    "Cache-Control": "no-store",
    "Set-Cookie": visitorCookieHeader(request, visitor.visitorId),
  };

  if (visitor.isNew) {
    return Response.json({ entries: [] }, { headers });
  }

  try {
    const entries = await getLessonRepository().listByOwner(visitor.visitorId, 30);
    return Response.json({ entries }, { headers });
  } catch (error) {
    console.error(
      "[history] could not list lessons:",
      error instanceof Error ? error.name : "unknown",
    );
    return Response.json(
      {
        error: {
          code: "history_unavailable",
          message: "Could not load your history right now. Please try again.",
        },
      },
      { status: 500, headers },
    );
  }
}
