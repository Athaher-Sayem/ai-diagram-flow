import { randomBytes } from "node:crypto";
import { getLessonRepository } from "@/lib/lessons/store";
import { isUuid, resolveVisitor } from "@/lib/lessons/visitor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

const headers = { "Cache-Control": "no-store" };

function newShareId(): string {
  return randomBytes(9).toString("base64url");
}

/**
 * POST /api/lessons/:id/share
 * Creates (or returns) a public read-only share link for a saved lesson.
 */
export async function POST(_request: Request, context: RouteContext): Promise<Response> {
  const { id } = await context.params;
  if (!isUuid(id)) {
    return Response.json(
      { error: { code: "not_found", message: "This lesson was not found." } },
      { status: 404, headers },
    );
  }

  const repository = getLessonRepository();
  let existing;
  try {
    existing = await repository.get(id);
  } catch (error) {
    console.error(
      "[share] could not load lesson:",
      error instanceof Error ? error.name : "unknown",
    );
    return Response.json(
      { error: { code: "share_failed", message: "Could not create a share link right now." } },
      { status: 500, headers },
    );
  }

  if (!existing) {
    return Response.json(
      { error: { code: "not_found", message: "This lesson was not found." } },
      { status: 404, headers },
    );
  }

  if (existing.shareId) {
    return Response.json(
      { shareId: existing.shareId, path: `/s/${existing.shareId}` },
      { headers },
    );
  }

  // Retry a couple of times in case a random share id collides.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const candidate = newShareId();
    try {
      const effective = await repository.setShareId(id, candidate);
      if (!effective) {
        return Response.json(
          { error: { code: "not_found", message: "This lesson was not found." } },
          { status: 404, headers },
        );
      }
      return Response.json({ shareId: effective, path: `/s/${effective}` }, { headers });
    } catch (error) {
      if (attempt === 2) {
        console.error(
          "[share] could not set share id:",
          error instanceof Error ? error.name : "unknown",
        );
      }
    }
  }

  return Response.json(
    { error: { code: "share_failed", message: "Could not create a share link right now." } },
    { status: 500, headers },
  );
}

/**
 * DELETE /api/lessons/:id/share
 * Revokes the public share link for a lesson owned by the visitor cookie. The
 * lesson itself stays in the owner's library; the old share URL returns 404.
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
    const cleared = await getLessonRepository().clearShareId(id, visitor.visitorId);
    if (!cleared) {
      return Response.json(
        { error: { code: "not_found", message: "This lesson was not found." } },
        { status: 404, headers },
      );
    }
    return new Response(null, { status: 204, headers });
  } catch (error) {
    console.error(
      "[share] could not revoke share id:",
      error instanceof Error ? error.name : "unknown",
    );
    return Response.json(
      { error: { code: "share_failed", message: "Could not revoke this share link right now." } },
      { status: 500, headers },
    );
  }
}
