// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  consumeLessonStream,
  LessonHttpError,
} from "@/lib/client/lesson-stream";
import { encodeSseEvent } from "@/lib/http/sse";
import type { LessonEvent } from "@/lib/lessons/events";

function streamResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(body, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });
}

describe("client lesson event stream", () => {
  it("parses typed events even when network chunks split frames", async () => {
    const text =
      encodeSseEvent("meta", { lessonId: "lesson-1", cached: false }) +
      encodeSseEvent("progress", { stage: "planning", message: "Planning the explanation" }) +
      encodeSseEvent("progress", { stage: "building", message: "Building the scene", attempt: 1 }) +
      ": keep-alive\n\n" +
      "event: unknown-event\ndata: {\"ignored\":true}\n\n" +
      "event: progress\ndata: not-json\n\n" +
      encodeSseEvent("done", { lessonId: "lesson-1", saved: false });

    const cutPoints = [13, text.length / 3, text.length / 2, text.length - 7];
    const chunks: string[] = [];
    let previous = 0;
    for (const cut of [...cutPoints, text.length]) {
      const index = Math.floor(cut);
      if (index > previous) chunks.push(text.slice(previous, index));
      previous = index;
    }

    const events: LessonEvent[] = [];
    await consumeLessonStream(streamResponse(chunks), (event) => events.push(event));

    // Unknown events and malformed JSON frames are ignored.
    expect(events.map((event) => event.event)).toEqual([
      "meta",
      "progress",
      "progress",
      "done",
    ]);
    expect(events[0]).toEqual({
      event: "meta",
      data: { lessonId: "lesson-1", cached: false },
    });
    expect(events[2]).toEqual({
      event: "progress",
      data: { stage: "building", message: "Building the scene", attempt: 1 },
    });
    expect(events[3]).toEqual({
      event: "done",
      data: { lessonId: "lesson-1", saved: false },
    });
  });

  it("turns a non-OK JSON error response into a LessonHttpError with its message", async () => {
    const response = Response.json(
      { error: { code: "invalid_input", message: "Paste at most 18,000 characters." } },
      { status: 400 },
    );
    let thrown: unknown;
    try {
      await consumeLessonStream(response, () => undefined);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(LessonHttpError);
    expect((thrown as LessonHttpError).status).toBe(400);
    expect((thrown as LessonHttpError).message).toBe("Paste at most 18,000 characters.");
  });

  it("uses a generic message when an error response is not JSON", async () => {
    const response = new Response("upstream problem", { status: 502 });
    await expect(consumeLessonStream(response, () => undefined)).rejects.toMatchObject({
      name: "LessonHttpError",
      status: 502,
      message: /HTTP 502/,
    });
  });

  it("rejects a response without a body", async () => {
    const response = new Response(null, { status: 200 });
    await expect(consumeLessonStream(response, () => undefined)).rejects.toThrow(
      /empty stream/i,
    );
  });
});
