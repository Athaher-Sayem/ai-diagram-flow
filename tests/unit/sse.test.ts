import { describe, expect, it } from "vitest";
import { createSseParser, encodeSseEvent, type SseMessage } from "@/lib/http/sse";

describe("Server-Sent Events framing", () => {
  it("encodes one event with a single-line JSON payload", () => {
    const frame = encodeSseEvent("progress", {
      stage: "building",
      message: "Building the scene",
    });
    expect(frame).toBe(
      'event: progress\ndata: {"stage":"building","message":"Building the scene"}\n\n',
    );
  });

  it("parses events split across chunks and multiple events in one chunk", () => {
    const received: SseMessage[] = [];
    const parser = createSseParser((message) => received.push(message));

    parser.push('event: prog');
    parser.push('ress\ndata: {"stage":"planning"}\n\nevent: scene-ready\ndata: {"title":"x"');
    parser.push("}\n\n");
    expect(received).toEqual([
      { event: "progress", data: '{"stage":"planning"}' },
      { event: "scene-ready", data: '{"title":"x"}' },
    ]);
  });

  it("supports CRLF line endings, comments, and multi-line data", () => {
    const received: SseMessage[] = [];
    const parser = createSseParser((message) => received.push(message));

    parser.push(": keep-alive\r\n\r\n");
    parser.push("event: answer-delta\r\ndata: line one\r\ndata: line two\r\n\r\n");
    parser.push("data: default event\n\n");

    expect(received).toEqual([
      { event: "answer-delta", data: "line one\nline two" },
      { event: "message", data: "default event" },
    ]);
  });

  it("flushes a trailing frame without a final blank line", () => {
    const received: SseMessage[] = [];
    const parser = createSseParser((message) => received.push(message));

    parser.push('event: done\ndata: {"ok":true}');
    expect(received).toEqual([]);
    parser.flush();
    expect(received).toEqual([{ event: "done", data: '{"ok":true}' }]);
  });

  it("ignores empty frames and fields other than event and data", () => {
    const received: SseMessage[] = [];
    const parser = createSseParser((message) => received.push(message));

    parser.push("\n\nid: 7\nretry: 1000\nevent: ping\ndata: ok\n\n");
    expect(received).toEqual([{ event: "ping", data: "ok" }]);
  });
});
