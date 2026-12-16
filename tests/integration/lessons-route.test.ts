// @vitest-environment node
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { POST } from "@/app/api/lessons/route";
import { createSseParser } from "@/lib/http/sse";
import { makeValidScene } from "../fixtures/scenes";

type MockReply = { status?: number; body?: unknown; content?: string };
type RecordedRequest = {
  url: string;
  method: string;
  headers: http.IncomingHttpHeaders;
  body: {
    model?: string;
    stream?: boolean;
    messages?: Array<{ role: string; content: string }>;
  } | null;
};

let server: http.Server;
let baseUrl: string;
let replies: MockReply[] = [];
let requests: RecordedRequest[] = [];
const envBackup: Record<string, string | undefined> = {};

const validScene = makeValidScene();

function makeRequest(body: unknown): Request {
  return new Request("http://localhost/api/lessons", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function readSse(response: Response) {
  const raw = await response.text();
  const events: Array<{ event: string; data: Record<string, unknown> }> = [];
  const parser = createSseParser((message) => {
    events.push({ event: message.event, data: JSON.parse(message.data) });
  });
  parser.push(raw);
  parser.flush();
  return { raw, events };
}

beforeAll(async () => {
  for (const key of [
    "OPENCODE_API_KEY",
    "OPENCODE_API",
    "OPENCODE_MODEL",
    "OPENCODE_BASE_URL",
    "OPENCODE_USER_AGENT",
  ]) {
    envBackup[key] = process.env[key];
  }

  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      requests.push({
        url: req.url ?? "",
        method: req.method ?? "",
        headers: req.headers,
        body: raw ? (JSON.parse(raw) as RecordedRequest["body"]) : null,
      });
      const reply = replies.shift() ?? { status: 500, body: { error: { message: "No mock reply" } } };
      if (reply.content !== undefined) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            choices: [{ message: { role: "assistant", content: reply.content } }],
          }),
        );
      } else {
        res.writeHead(reply.status ?? 500, { "Content-Type": "application/json" });
        res.end(JSON.stringify(reply.body ?? { error: { message: "Mock error" } }));
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;

  process.env.OPENCODE_API_KEY = "test-key";
  delete process.env.OPENCODE_API;
  process.env.OPENCODE_MODEL = "deepseek-v4.1-flash";
  process.env.OPENCODE_BASE_URL = baseUrl;
  delete process.env.OPENCODE_USER_AGENT;
});

afterEach(() => {
  replies = [];
  requests = [];
  process.env.OPENCODE_API_KEY = "test-key";
  delete process.env.OPENCODE_API;
  process.env.OPENCODE_BASE_URL = baseUrl;
  process.env.OPENCODE_MODEL = "deepseek-v4.1-flash";
});

afterAll(async () => {
  for (const [key, value] of Object.entries(envBackup)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
});

describe("POST /api/lessons", () => {
  it("streams progress and a validated scene through the OpenCode Go adapter", async () => {
    replies = [{ content: JSON.stringify(validScene) }];

    const response = await POST(makeRequest({ input: "How a tiny job queue works" }));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    expect(response.headers.get("cache-control")).toContain("no-cache");

    const { raw, events } = await readSse(response);
    expect(raw).toContain("event: scene-ready");

    expect(events.map((item) => item.event)).toEqual([
      "meta",
      "progress",
      "progress",
      "progress",
      "progress",
      "scene-ready",
      "done",
    ]);
    expect(events[0].data).toMatchObject({ cached: false });
    expect(typeof events[0].data.lessonId).toBe("string");

    const stages = events
      .filter((item) => item.event === "progress")
      .map((item) => item.data.stage);
    expect(stages).toEqual(["planning", "building", "checking", "laying-out"]);

    const ready = events.find((item) => item.event === "scene-ready")!.data;
    expect((ready.scene as { title: string }).title).toBe(validScene.title);
    expect((ready.positioned as { nodes: unknown[] }).nodes).toHaveLength(3);
    expect(ready.lessonId).toBe(events[0].data.lessonId);

    expect(events[events.length - 1].data).toMatchObject({ saved: false });

    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe("/openai/v1/chat/completions");
    expect(requests[0].method).toBe("POST");
    expect(requests[0].headers.authorization).toBe("Bearer test-key");
    expect(String(requests[0].headers["x-opencode-session"])).toMatch(/^ses_/);
    expect(String(requests[0].headers["user-agent"])).toContain("theater-mode-learning/");
    expect(requests[0].body?.model).toBe("deepseek-v4.1-flash");
    expect(requests[0].body?.stream).toBe(false);
    expect(requests[0].body?.messages?.[0].role).toBe("system");
    expect(requests[0].body?.messages?.[1].content).toContain(
      "Topic to explain: How a tiny job queue works",
    );
    expect(raw).not.toContain("test-key");
  });

  it("repairs an invalid scene with a second call and keeps the same session", async () => {
    const broken = makeValidScene();
    broken.steps[0].packets![0].edge = "missing-edge";
    replies = [
      { content: JSON.stringify(broken) },
      { content: JSON.stringify(validScene) },
    ];

    const response = await POST(makeRequest({ input: "Explain job queues" }));
    const { events } = await readSse(response);
    expect(events.some((item) => item.event === "scene-ready")).toBe(true);
    expect(requests).toHaveLength(2);
    expect(requests[1].headers["x-opencode-session"]).toBe(
      requests[0].headers["x-opencode-session"],
    );
    const secondMessages = requests[1].body?.messages ?? [];
    expect(secondMessages).toHaveLength(4);
    expect(secondMessages[2].role).toBe("assistant");
    expect(secondMessages[3].role).toBe("user");
    expect(secondMessages[3].content).toContain('unknown packet edge "missing-edge"');
  });

  it("emits diagram-error after three invalid attempts and never scene-ready", async () => {
    const broken = makeValidScene();
    broken.edges[0].to = "missing-node";
    replies = [
      { content: JSON.stringify(broken) },
      { content: JSON.stringify(broken) },
      { content: JSON.stringify(broken) },
    ];

    const response = await POST(makeRequest({ input: "Explain queues" }));
    const { events } = await readSse(response);
    expect(requests).toHaveLength(3);
    expect(events.some((item) => item.event === "scene-ready")).toBe(false);
    const diagramError = events.find((item) => item.event === "diagram-error");
    expect(diagramError?.data.message).toMatch(/did not pass validation after 3 attempts/i);
    expect(events[events.length - 1]).toMatchObject({
      event: "done",
      data: { diagramFailed: true, saved: false },
    });
  });

  it("maps an upstream 401 to a safe auth error and does not retry", async () => {
    replies = [{ status: 401, body: { error: { message: "invalid api key test-key" } } }];

    const response = await POST(makeRequest({ input: "Explain queues" }));
    const { raw, events } = await readSse(response);
    expect(requests).toHaveLength(1);
    expect(events.map((item) => item.event)).toEqual([
      "meta",
      "progress",
      "progress",
      "error",
      "done",
    ]);
    const error = events.find((item) => item.event === "error")!.data;
    expect(error).toMatchObject({ scope: "generation", code: "auth", retryable: false });
    expect(String(error.message)).toMatch(/rejected the server's API key/i);
    expect(raw).not.toContain("test-key");
  });

  it("reports missing provider configuration as a generation error", async () => {
    delete process.env.OPENCODE_API_KEY;
    delete process.env.OPENCODE_API;

    const response = await POST(makeRequest({ input: "Explain queues" }));
    const { events } = await readSse(response);
    expect(requests).toHaveLength(0);
    const error = events.find((item) => item.event === "error")!.data;
    expect(error).toMatchObject({ scope: "generation", code: "config", retryable: false });
    expect(String(error.message)).toMatch(/not configured on the server/i);
  });

  it("rejects malformed JSON and invalid inputs before opening a stream", async () => {
    const badJson = await POST(makeRequest("{not json"));
    expect(badJson.status).toBe(400);
    expect((await badJson.json()).error.code).toBe("invalid_json");

    const empty = await POST(makeRequest({ input: "   " }));
    expect(empty.status).toBe(400);
    expect((await empty.json()).error.code).toBe("invalid_input");

    const tooLong = await POST(makeRequest({ input: "x".repeat(18_001) }));
    expect(tooLong.status).toBe(400);
    expect((await tooLong.json()).error.message).toMatch(/18,000/);

    const extraField = await POST(makeRequest({ input: "ok", extra: true }));
    expect(extraField.status).toBe(400);
    expect(requests).toHaveLength(0);
  });
});
