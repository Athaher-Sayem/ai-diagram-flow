import { afterEach, describe, expect, it, vi } from "vitest";
import {
  deleteLesson,
  fetchHistory,
  fetchLesson,
  revokeShare,
  shareLesson,
} from "@/lib/client/api";
import { LessonHttpError } from "@/lib/client/lesson-stream";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("client api helpers", () => {
  it("fetches history and falls back to an empty list for malformed payloads", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ entries: [{ id: "1", title: "A" }] }))
      .mockResolvedValueOnce(new Response("not json", { status: 200 }))
      .mockResolvedValueOnce(jsonResponse({ entries: [] }));
    await expect(fetchHistory()).resolves.toEqual([{ id: "1", title: "A" }]);
    await expect(fetchHistory()).resolves.toEqual([]);
    await expect(fetchHistory()).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledWith("/api/history", { cache: "no-store" });
  });

  it("throws LessonHttpError with the server message on non-ok responses", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse(
        { error: { code: "history_unavailable", message: "History is down." } },
        503,
      ),
    );
    await expect(fetchHistory()).rejects.toMatchObject({
      name: "LessonHttpError",
      status: 503,
      message: "History is down.",
    });
    expect(new LessonHttpError(404, "Missing")).toBeInstanceOf(Error);
  });

  it("fetches a lesson, rejects missing payloads and encodes ids", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ lesson: { id: "abc", topic: "T" } }))
      .mockResolvedValueOnce(jsonResponse({}))
      .mockResolvedValueOnce(new Response("broken", { status: 200 }));
    await expect(fetchLesson("a/b")).resolves.toEqual({ id: "abc", topic: "T" });
    expect(fetchMock).toHaveBeenCalledWith("/api/lessons/a%2Fb", { cache: "no-store" });
    await expect(fetchLesson("missing")).rejects.toMatchObject({
      status: 200,
      message: "Could not load that lesson right now.",
    });
    await expect(fetchLesson("broken-json")).rejects.toMatchObject({
      message: "Could not load that lesson right now.",
    });
  });

  it("shares, revokes and deletes lessons with the expected methods and paths", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ shareId: "share123", path: "/s/share123" }))
      .mockResolvedValueOnce(jsonResponse({ shareId: "only-id" }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(
        jsonResponse({ error: { message: "Could not delete." } }, 500),
      );

    await expect(shareLesson("id 1")).resolves.toEqual({
      shareId: "share123",
      path: "/s/share123",
    });
    expect(fetchMock).toHaveBeenNthCalledWith(1, "/api/lessons/id%201/share", {
      method: "POST",
    });
    await expect(shareLesson("x")).rejects.toMatchObject({
      message: "Could not create a share link right now.",
    });
    await expect(revokeShare("id 2")).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenNthCalledWith(3, "/api/lessons/id%202/share", {
      method: "DELETE",
    });
    await expect(deleteLesson("id 3")).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenNthCalledWith(4, "/api/lessons/id%203", {
      method: "DELETE",
    });
    await expect(deleteLesson("id 4")).rejects.toMatchObject({
      status: 500,
      message: "Could not delete.",
    });
  });
});
