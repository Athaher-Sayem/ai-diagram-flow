import { buildLegacyLessonPlan } from "@/lib/lessons/plan";
import { getLessonRepository } from "@/lib/lessons/store";
import { isUuid, resolveVisitor } from "@/lib/lessons/visitor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

const headers = { "Cache-Control": "no-store" };

/**
 * GET /api/lessons/:id
 * Returns a saved lesson (scene, plan and written answer turns) to reopen it
 * without calling the AI again. Pasted material stays server-side. Legacy rows
 * without a stored plan get a synthesized plan so the read-along UI works.
 */
export async function GET(_request: Request, context: RouteContext): Promise<Response> {
  const { id } = await context.params;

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

  const plan =
    stored.plan ?? buildLegacyLessonPlan({ scene: stored.scene, turns: stored.turns });

  return Response.json(
    {
      lesson: {
        id: stored.id,
        topic: stored.topic,
        positioned: stored.positioned,
        turns: stored.turns,
        plan,
        isExample: false,
        saved: true,
        shareId: stored.shareId ?? null,
      },
    },
    { headers },
  );
}

/**
 * DELETE /api/lessons/:id
 * Removes a saved lesson for its owning visitor (anonymous cookie). Other
 * visitors get 404 — never revealing whether the lesson exists.
 */
export async function DELETE(request: Request, context: RouteContext): Promise<Response> {
  const { id } = await context.params;
  if (!isUuid(id)) {
    return Response.json(
      { error: { code: "not_found", message: "This lesson was not found." } },
      { status: 404, headers },
    );
  }

  const visitor = resolveVisitor(request);
  if (visitor.isNew) {
    return Response.json(
      { error: { code: "not_found", message: "This lesson was not found." } },
      { status: 404, headers },
    );
  }

  try {
    const deleted = await getLessonRepository().deleteOwned(id, visitor.visitorId);
    if (!deleted) {
      return Response.json(
        { error: { code: "not_found", message: "This lesson was not found." } },
        { status: 404, headers },
      );
    }
    return new Response(null, { status: 204, headers });
  } catch (error) {
    console.error(
      "[lessons] could not delete lesson:",
      error instanceof Error ? error.name : "unknown",
    );
    return Response.json(
      { error: { code: "delete_failed", message: "Could not delete this lesson right now." } },
      { status: 500, headers },
    );
  }
}
