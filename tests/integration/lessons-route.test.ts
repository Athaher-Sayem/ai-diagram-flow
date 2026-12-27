// @vitest-environment node
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/lessons/route";
import { MemoryKeyValueStore, setKeyValueStore } from "@/lib/cache";
import { readCachedLesson } from "@/lib/cache/lesson-cache";
import { createSseParser } from "@/lib/http/sse";
import { computeTopicHash } from "@/lib/lessons/topic-hash";
import { readCookie, VISITOR_COOKIE } from "@/lib/lessons/visitor";
import {
  getLessonRepository,
  MemoryLessonRepository,
  setLessonRepository,
} from "@/lib/lessons/store";
import { makeValidScene } from "../fixtures/scenes";
import { makePlanForScene } from "../fixtures/lesson-plan";

type MockReply =
  | { kind: "json"; status?: number; content?: string; body?: unknown }
  | { kind: "sse"; chunks: string[]; status?: number };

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
const validPlan = makePlanForScene(validScene);
const PLAN_REPLY: MockReply = { kind: "json", content: JSON.stringify(validPlan) };

const ANSWER_TEXT = [
  "[[SECTION:accept]]The API accepts the job and hands it to a worker.",
  "",
  "[[SECTION:work]]The worker loads the job row from the database.",
  "",
  "[[SECTION:failure]]A failed job is recorded so it can be retried.",
  "",
  "[[SECTION:wrap-up]]The API replies quickly and a retry queue protects new jobs.",
  "",
  "[[FOLLOWUPS]]",
  "- What happens if two workers take the same job?",
  "- How should the retry delay be chosen?",
  "- What should the API return while a job is queued?",
].join("\n");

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
    "AI_PROVIDER",
    "AI_API_KEY",
    "AI_MODEL",
    "AI_BASE_URL",
    "AI_USER_AGENT",
  ]) {
    envBackup[key] = process.env[key];
  }

  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      const recorded: RecordedRequest = {
        url: req.url ?? "",
        method: req.method ?? "",
        headers: req.headers,
        body: raw ? (JSON.parse(raw) as RecordedRequest["body"]) : null,
      };
      requests.push(recorded);
      // Scene/plan JSON calls and streamed answer calls run in parallel. Pick
      // the next queued reply of the matching kind so arrival order can't flake.
      const wantsStream = recorded.body?.stream === true;
      const matchingIndex = replies.findIndex(
        (candidate) => (candidate.kind === "sse") === wantsStream,
      );
      const reply = (matchingIndex >= 0 ? replies.splice(matchingIndex, 1)[0] : replies.shift()) ?? {
        kind: "json" as const,
        status: 500,
        body: { error: { message: "No mock reply" } },
      };
      if (reply.kind === "sse") {
        res.writeHead(reply.status ?? 200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
        });
        for (const chunk of reply.chunks) {
          res.write(
            `data: ${JSON.stringify({ choices: [{ delta: { content: chunk } }] })}\n\n`,
          );
        }
        res.write("data: [DONE]\n\n");
        res.end();
        return;
      }
      if (reply.content !== undefined) {
        res.writeHead(reply.status ?? 200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            choices: [{ message: { role: "assistant", content: reply.content } }],
          }),
        );
        return;
      }
      res.writeHead(reply.status ?? 500, { "Content-Type": "application/json" });
      res.end(JSON.stringify(reply.body ?? { error: { message: "Mock error" } }));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

beforeEach(() => {
  setLessonRepository(new MemoryLessonRepository());
  setKeyValueStore(new MemoryKeyValueStore());
});

afterEach(() => {
  replies = [];
  requests = [];
  process.env.AI_PROVIDER = "openai-compatible";
  process.env.AI_API_KEY = "test-key";
  process.env.AI_MODEL = "test-model";
  process.env.AI_BASE_URL = baseUrl;
  delete process.env.AI_USER_AGENT;
});

beforeAll(() => {
  process.env.AI_PROVIDER = "openai-compatible";
  process.env.AI_API_KEY = "test-key";
  process.env.AI_MODEL = "test-model";
  process.env.AI_BASE_URL = baseUrl;
  delete process.env.AI_USER_AGENT;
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
  it("streams the plan first, then builds the scene and written answer in parallel and saves the plan", async () => {
    replies = [
      PLAN_REPLY,
      { kind: "json", content: JSON.stringify(validScene) },
      { kind: "sse", chunks: [ANSWER_TEXT.slice(0, 260), ANSWER_TEXT.slice(260)] },
    ];

    const response = await POST(makeRequest({ input: "How a tiny job queue works" }));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    expect(response.headers.get("cache-control")).toContain("no-cache");

    const { raw, events } = await readSse(response);
    const names = events.map((item) => item.event);
    expect(names[0]).toBe("meta");
    expect(names).toContain("plan-ready");
    expect(names).toContain("scene-ready");
    expect(names).toContain("answer-plan");
    expect(names.filter((name) => name === "answer-delta").length).toBeGreaterThanOrEqual(1);
    expect(names).toContain("answer-done");
    expect(names[names.length - 1]).toBe("done");

    const stages = events
      .filter((item) => item.event === "progress")
      .map((item) => item.data.stage);
    expect(stages).toEqual(["planning", "answering", "building", "checking", "laying-out"]);

    const planReadyIndex = names.indexOf("plan-ready");
    const answerPlanIndex = names.indexOf("answer-plan");
    const sceneIndex = names.indexOf("scene-ready");
    const doneIndex = names.indexOf("answer-done");
    const finalIndex = names.indexOf("done");
    expect(planReadyIndex).toBeLessThan(answerPlanIndex);
    expect(answerPlanIndex).toBeLessThan(sceneIndex);
    expect(sceneIndex).toBeLessThan(doneIndex);
    expect(doneIndex).toBeLessThan(finalIndex);

    expect(events[planReadyIndex].data.plan).toEqual(validPlan);

    const ready = events[sceneIndex].data;
    expect((ready.scene as { title: string }).title).toBe(validScene.title);
    expect((ready.positioned as { nodes: unknown[] }).nodes).toHaveLength(3);
    const lessonId = String(events[0].data.lessonId);
    expect(ready.lessonId).toBe(lessonId);

    const answerPlan = events[answerPlanIndex].data;
    expect(answerPlan.turnIndex).toBe(0);
    expect((answerPlan.sections as Array<{ id: string }>).map((section) => section.id)).toEqual([
      "accept",
      "work",
      "failure",
      "wrap-up",
    ]);

    const answerDone = events[doneIndex].data;
    expect((answerDone.sections as Array<{ id: string }>).map((section) => section.id)).toEqual([
      "accept",
      "work",
      "failure",
      "wrap-up",
    ]);
    expect(answerDone.followUps).toHaveLength(3);
    expect(events[finalIndex].data).toMatchObject({ lessonId, saved: true, cached: false });

    // Keys never appear in the stream.
    expect(raw).not.toContain("test-key");

    // Upstream: a plan JSON call, then a scene JSON call and a streaming answer
    // call in parallel, all on the same session.
    expect(requests).toHaveLength(3);
    const planRequest = requests[0];
    expect(planRequest.url).toBe("/chat/completions");
    expect(planRequest.headers.authorization).toBe("Bearer test-key");
    expect(planRequest.headers["x-opencode-session"]).toBeUndefined();
    expect(String(planRequest.headers["user-agent"])).toContain("theater-mode-learning/");
    expect(planRequest.body?.model).toBe("test-model");
    expect(planRequest.body?.stream).toBe(false);
    expect(planRequest.body?.messages?.[0].content).toMatch(/lesson plan/i);
    expect(planRequest.body?.messages?.[1].content).toContain("How a tiny job queue works");

    const nonStream = requests.filter((request) => request.body?.stream !== true);
    expect(nonStream).toHaveLength(2);
    const sceneRequest = nonStream[1];
    const answerRequest = requests.find((request) => request.body?.stream === true)!;
    expect(answerRequest).toBeTruthy();
    for (const request of requests) {
      expect(request.headers["x-opencode-session"]).toBeUndefined();
      expect(request.headers.authorization).toBe("Bearer test-key");
    }
    expect(sceneRequest.body?.messages?.[1].content).toContain("ACCEPTED LESSON PLAN");
    expect(sceneRequest.body?.messages?.[1].content).toContain("architecture");
    expect(answerRequest.body?.messages?.[0].content).toContain("OUTPUT FORMAT");
    expect(answerRequest.body?.messages?.[1].content).toContain("LESSON PLAN");
    expect(answerRequest.body?.messages?.[1].content).toContain("[[SECTION:wrap-up]]");
    expect(answerRequest.body?.messages?.[1].content).toContain("being built in parallel");

    const saved = await getLessonRepository().get(lessonId);
    expect(saved).not.toBeNull();
    expect(saved?.topic).toBe("How a tiny job queue works");
    expect(saved?.turns).toHaveLength(1);
    expect(saved?.turns[0].question).toBeNull();
    expect(saved?.turns[0].sections.map((section) => section.id)).toEqual([
      "accept",
      "work",
      "failure",
      "wrap-up",
    ]);
    expect(saved?.turns[0].followUps).toHaveLength(3);
    expect(saved?.scene.title).toBe(validScene.title);
    expect(saved?.plan).toEqual(validPlan);

    // The visitor cookie is set, the lesson is owned by that visitor, and the
    // finished content (including the plan) is stored in the topic cache.
    const visitorId = readCookie(response.headers.get("set-cookie"), VISITOR_COOKIE);
    expect(visitorId).toMatch(/^[0-9a-f-]{36}$/);
    expect(saved?.ownerId).toBe(visitorId);
    const hash = computeTopicHash({ topic: "How a tiny job queue works" });
    expect(saved?.topicHash).toBe(hash);
    const cached = await readCachedLesson(hash);
    expect(cached?.scene.title).toBe(validScene.title);
    expect(cached?.plan).toEqual(validPlan);
    expect(cached?.turns).toHaveLength(1);
    expect(cached?.turns[0].sections[0].id).toBe("accept");
  });

  it("serves a second identical request from cache with the plan and without another AI call", async () => {
    replies = [
      PLAN_REPLY,
      { kind: "json", content: JSON.stringify(validScene) },
      { kind: "sse", chunks: [ANSWER_TEXT] },
    ];

    const first = await POST(makeRequest({ input: "How a tiny job queue works" }));
    const firstEvents = (await readSse(first)).events;
    expect(requests).toHaveLength(3);
    const visitorId = readCookie(first.headers.get("set-cookie"), VISITOR_COOKIE)!;
    const firstId = String(firstEvents[0].data.lessonId);

    const second = await POST(
      new Request("http://localhost/api/lessons", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: `${VISITOR_COOKIE}=${visitorId}`,
          "x-forwarded-for": "203.0.113.31",
        },
        body: JSON.stringify({ input: "how a tiny job queue works" }),
      }),
    );
    const secondEvents = (await readSse(second)).events;
    // No additional upstream calls: the scene, plan and answer came from the cache.
    expect(requests).toHaveLength(3);
    expect(secondEvents.map((item) => item.event)).toEqual([
      "meta",
      "plan-ready",
      "scene-ready",
      "answer-plan",
      "answer-done",
      "done",
    ]);
    expect(secondEvents[0].data.cached).toBe(true);
    expect(secondEvents[1].data.plan).toEqual(validPlan);
    const done = secondEvents.find((item) => item.event === "done")!.data;
    expect(done).toMatchObject({ saved: true, cached: true });
    const secondId = String(secondEvents[0].data.lessonId);
    expect(secondId).not.toBe(firstId);
    const history = await getLessonRepository().listByOwner(visitorId, 10);
    expect(history).toHaveLength(2);
    expect(history[0].chapterCount).toBe(4);
  });

  it("stops new lessons at the daily limit without calling the provider", async () => {
    vi.stubEnv("AI_DAILY_LIMIT", "1");
    try {
      await getLessonRepository().countAiRequest();
      const response = await POST(makeRequest({ input: "How does DNS work?" }));
      expect(response.status).toBe(429);
      expect(requests).toHaveLength(0);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("repairs an invalid scene with a second call, then writes the answer", async () => {
    const broken = makeValidScene();
    broken.steps[0].packets![0].edge = "missing-edge";
    replies = [
      PLAN_REPLY,
      { kind: "json", content: JSON.stringify(broken) },
      { kind: "json", content: JSON.stringify(validScene) },
      { kind: "sse", chunks: [ANSWER_TEXT] },
    ];

    const response = await POST(makeRequest({ input: "Explain job queues" }));
    const { events } = await readSse(response);
    expect(events.some((item) => item.event === "scene-ready")).toBe(true);
    expect(events.some((item) => item.event === "answer-done")).toBe(true);
    expect(requests).toHaveLength(4);
    const jsonRequests = requests.filter((request) => request.body?.stream !== true);
    expect(jsonRequests).toHaveLength(3);
    expect(jsonRequests[2].headers["x-opencode-session"]).toBeUndefined();
    expect(jsonRequests[2].url).toBe("/chat/completions");
    const secondMessages = jsonRequests[2].body?.messages ?? [];
    expect(secondMessages).toHaveLength(4);
    expect(secondMessages[2].role).toBe("assistant");
    expect(secondMessages[3].role).toBe("user");
    expect(secondMessages[3].content).toContain('unknown packet edge "missing-edge"');
  });

  it("still streams a written answer from the plan when only the diagram fails after three attempts", async () => {
    const broken = makeValidScene();
    broken.edges[0].to = "missing-node";
    replies = [
      PLAN_REPLY,
      { kind: "json", content: JSON.stringify(broken) },
      { kind: "json", content: JSON.stringify(broken) },
      { kind: "json", content: JSON.stringify(broken) },
      { kind: "sse", chunks: [ANSWER_TEXT] },
    ];

    const response = await POST(makeRequest({ input: "Explain job queues" }));
    const { events } = await readSse(response);
    expect(requests).toHaveLength(5);

    const names = events.map((item) => item.event);
    expect(names).toContain("plan-ready");
    expect(names).not.toContain("scene-ready");
    expect(names).toContain("diagram-error");
    expect(names).toContain("answer-plan");

    const diagramError = events.find((item) => item.event === "diagram-error")!;
    expect(diagramError.data.message).toMatch(/did not pass validation after 3 attempts/i);

    const plan = events.find((item) => item.event === "answer-plan")!.data;
    expect((plan.sections as Array<{ id: string }>).map((section) => section.id)).toEqual([
      "accept",
      "work",
      "failure",
      "wrap-up",
    ]);

    const answerDone = events.find((item) => item.event === "answer-done")!.data;
    expect((answerDone.sections as Array<{ id: string }>).map((section) => section.id)).toEqual([
      "accept",
      "work",
      "failure",
      "wrap-up",
    ]);
    expect((answerDone.followUps as string[]).length).toBe(3);

    expect(events[events.length - 1]).toMatchObject({
      event: "done",
      data: { saved: false, diagramFailed: true },
    });

    // The answer prompt is built from the accepted plan, not from a missing diagram.
    const answerPrompt = requests.find((request) => request.body?.stream === true)!.body
      ?.messages?.[1].content ?? "";
    expect(answerPrompt).toContain("LESSON PLAN");
    expect(answerPrompt).toContain("[[SECTION:accept]]");

    const lessonId = String(events[0].data.lessonId);
    expect(await getLessonRepository().get(lessonId)).toBeNull();
  });

  it("maps an upstream 401 during planning to a safe auth error and does not retry", async () => {
    replies = [
      {
        kind: "json",
        status: 401,
        body: { error: { message: "invalid api key test-key" } },
      },
    ];

    const response = await POST(makeRequest({ input: "Explain queues" }));
    const { raw, events } = await readSse(response);
    expect(requests).toHaveLength(1);
    expect(events.map((item) => item.event)).toEqual(["meta", "progress", "error", "done"]);
    const error = events.find((item) => item.event === "error")!.data;
    expect(error).toMatchObject({ scope: "generation", code: "auth", retryable: false });
    expect(String(error.message)).toMatch(/rejected the server's API key/i);
    expect(raw).not.toContain("test-key");
  });

  it("reports an answer failure while leaving the saved state false", async () => {
    replies = [
      PLAN_REPLY,
      { kind: "json", content: JSON.stringify(validScene) },
      { kind: "sse", chunks: [], status: 503 },
    ];

    const response = await POST(makeRequest({ input: "Explain queues" }));
    const { events } = await readSse(response);
    expect(events.some((item) => item.event === "scene-ready")).toBe(true);
    const names = events.map((item) => item.event);
    expect(names).toContain("error");
    expect(names).not.toContain("answer-done");
    const error = events.find((item) => item.event === "error")!.data;
    expect(error).toMatchObject({ scope: "answer", code: "upstream" });
    expect(events[events.length - 1]).toMatchObject({
      event: "done",
      data: { saved: false },
    });
    expect(await getLessonRepository().get(String(events[0].data.lessonId))).toBeNull();
  });

  it("reports missing provider configuration as a generation error", async () => {
    delete process.env.AI_API_KEY;
    delete process.env.AI_MODEL;
    delete process.env.AI_BASE_URL;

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
