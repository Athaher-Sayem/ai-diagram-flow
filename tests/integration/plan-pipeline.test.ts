// @vitest-environment node
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST } from "@/app/api/lessons/route";
import { MemoryKeyValueStore, setKeyValueStore } from "@/lib/cache";
import { createSseParser } from "@/lib/http/sse";
import { computeTopicHash } from "@/lib/lessons/topic-hash";
import { readCookie, VISITOR_COOKIE } from "@/lib/lessons/visitor";
import {
  getLessonRepository,
  MemoryLessonRepository,
  setLessonRepository,
} from "@/lib/lessons/store";
import { makePlanForScene } from "../fixtures/lesson-plan";
import { makeValidScene } from "../fixtures/scenes";

type MockReply =
  | { kind: "json"; status?: number; content?: string; body?: unknown; delayMs?: number }
  | { kind: "sse"; chunks: string[]; status?: number; delayMs?: number };

type RecordedRequest = {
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

const validScene = makeValidScene();
const treeScene = { ...validScene, template: "tree" as const };
const validPlan = makePlanForScene(validScene);
const treePlan = makePlanForScene(treeScene);

const ANSWER_TEXT = [
  "[[SECTION:accept]]The API accepts the job and hands it to a worker immediately.",
  "",
  "[[SECTION:work]]The worker loads the job row from the database.",
  "",
  "[[SECTION:failure]]A failed job is recorded so it can be retried later.",
  "",
  "[[SECTION:wrap-up]]The API replies quickly and failed jobs are retried in the background.",
  "",
  "[[FOLLOWUPS]]",
  "- What happens if two workers take the same job?",
  "- How should the retry delay be chosen?",
  "- What should the API return while a job is queued?",
].join("\n");

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function makeRequest(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/api/lessons", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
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
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      void (async () => {
        const recorded: RecordedRequest = {
          headers: req.headers,
          body: raw ? (JSON.parse(raw) as RecordedRequest["body"]) : null,
        };
        requests.push(recorded);
        const wantsStream = recorded.body?.stream === true;
        const matchingIndex = replies.findIndex(
          (candidate) => (candidate.kind === "sse") === wantsStream,
        );
        const reply =
          (matchingIndex >= 0 ? replies.splice(matchingIndex, 1)[0] : replies.shift()) ?? {
            kind: "json" as const,
            status: 500,
            body: { error: { message: "No mock reply" } },
          };

        if (reply.delayMs) await delay(reply.delayMs);

        if (reply.kind === "sse") {
          res.writeHead(reply.status ?? 200, {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-cache",
          });
          for (const chunk of reply.chunks) {
            res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: chunk } }] })}\n\n`);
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
      })();
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.AI_PROVIDER = "openai-compatible";
  process.env.AI_API_KEY = "test-key";
  process.env.AI_MODEL = "test-model";
  process.env.AI_BASE_URL = baseUrl;
  delete process.env.AI_USER_AGENT;
});

beforeEach(() => {
  replies = [];
  requests = [];
  setLessonRepository(new MemoryLessonRepository());
  setKeyValueStore(new MemoryKeyValueStore());
  process.env.AI_PROVIDER = "openai-compatible";
  process.env.AI_API_KEY = "test-key";
  process.env.AI_MODEL = "test-model";
  process.env.AI_BASE_URL = baseUrl;
  delete process.env.AI_USER_AGENT;
});

afterEach(() => {
  delete process.env.RATE_LIMIT_GENERATE_MAX;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
});

describe("outline-first parallel pipeline through POST /api/lessons", () => {
  it("streams answer deltas before the delayed scene is ready (true parallel build)", async () => {
    replies = [
      { kind: "json", content: JSON.stringify(validPlan) },
      { kind: "json", content: JSON.stringify(validScene), delayMs: 200 },
      { kind: "sse", chunks: [ANSWER_TEXT] },
    ];

    const response = await POST(
      makeRequest({ input: "How a tiny job queue works" }, { "x-forwarded-for": "203.0.113.70" }),
    );
    const { events } = await readSse(response);
    const names = events.map((item) => item.event);

    const planReadyIndex = names.indexOf("plan-ready");
    const answerPlanIndex = names.indexOf("answer-plan");
    const firstDeltaIndex = names.indexOf("answer-delta");
    const sceneReadyIndex = names.indexOf("scene-ready");
    const answerDoneIndex = names.indexOf("answer-done");
    const doneIndex = names.indexOf("done");

    expect(planReadyIndex).toBeGreaterThanOrEqual(0);
    expect(planReadyIndex).toBeLessThan(answerPlanIndex);
    expect(answerPlanIndex).toBeLessThan(firstDeltaIndex);
    // The answer streams while the scene request is still deliberately delayed.
    expect(firstDeltaIndex).toBeLessThan(sceneReadyIndex);
    expect(sceneReadyIndex).toBeLessThan(answerDoneIndex);
    expect(answerDoneIndex).toBeLessThan(doneIndex);

    expect(events[planReadyIndex].data.plan).toEqual(validPlan);
    expect(events[doneIndex].data).toMatchObject({ saved: true, cached: false });
    expect(requests).toHaveLength(3);
  });

  it("repairs an invalid plan before starting scene and answer work", async () => {
    const invalid = makePlanForScene(validScene);
    for (const chapter of invalid.chapters) {
      for (const step of chapter.steps) step.isFailure = false;
    }
    replies = [
      { kind: "json", content: JSON.stringify(invalid) },
      { kind: "json", content: JSON.stringify(validPlan) },
      { kind: "json", content: JSON.stringify(validScene) },
      { kind: "sse", chunks: [ANSWER_TEXT] },
    ];

    const response = await POST(
      makeRequest({ input: "How a tiny job queue works" }, { "x-forwarded-for": "203.0.113.71" }),
    );
    const { events } = await readSse(response);
    const names = events.map((item) => item.event);
    expect(names).toContain("plan-ready");
    expect(events[names.length - 1]).toMatchObject({ event: "done", data: { saved: true } });
    expect(requests).toHaveLength(4);
    const jsonRequests = requests.filter((request) => request.body?.stream !== true);
    expect(jsonRequests).toHaveLength(3);
    const retryMessages = jsonRequests[1].body?.messages ?? [];
    expect(retryMessages.length).toBeGreaterThanOrEqual(3);
    expect(retryMessages[0].role).toBe("system");
    expect(retryMessages[1].role).toBe("user");
    expect(retryMessages[2].role).toBe("assistant");
    expect(retryMessages[3].role).toBe("user");
    expect(retryMessages[3].content).toMatch(/failure/i);
  });

  it("fails generation with plan_validation when the plan cannot be repaired", async () => {
    const broken = JSON.stringify({ version: 1, template: "architecture" });
    replies = [
      { kind: "json", content: broken },
      { kind: "json", content: broken },
      { kind: "json", content: broken },
    ];

    const response = await POST(
      makeRequest({ input: "How a tiny job queue works" }, { "x-forwarded-for": "203.0.113.72" }),
    );
    const { events } = await readSse(response);
    const names = events.map((item) => item.event);
    expect(names[0]).toBe("meta");
    expect(names).not.toContain("plan-ready");
    expect(names).not.toContain("scene-ready");
    expect(names).not.toContain("answer-delta");
    const error = events.find((item) => item.event === "error")!.data;
    expect(error).toMatchObject({ scope: "generation", code: "plan_validation", retryable: true });
    expect(events[names.length - 1]).toMatchObject({ event: "done", data: { saved: false } });
    expect(requests).toHaveLength(3);
    expect(requests.every((request) => request.body?.stream !== true)).toBe(true);
  });

  it("honors explicit template overrides in prompts, output and cache keys", async () => {
    replies = [
      { kind: "json", content: JSON.stringify(treePlan) },
      { kind: "json", content: JSON.stringify(treeScene) },
      { kind: "sse", chunks: [ANSWER_TEXT] },
      { kind: "json", content: JSON.stringify(validPlan) },
      { kind: "json", content: JSON.stringify(validScene) },
      { kind: "sse", chunks: [ANSWER_TEXT] },
    ];

    const first = await POST(
      makeRequest(
        { input: "How trees work", template: "tree" },
        { "x-forwarded-for": "203.0.113.73" },
      ),
    );
    expect(first.status).toBe(200);
    const firstEvents = (await readSse(first)).events;
    expect(firstEvents[0].data).toMatchObject({ cached: false });
    expect(firstEvents.find((item) => item.event === "plan-ready")!.data.plan).toMatchObject({
      template: "tree",
    });
    expect(requests).toHaveLength(3);
    const planPrompt = requests[0].body?.messages?.[1].content ?? "";
    expect(planPrompt).toMatch(/explicitly chose "tree"|MUST be "tree"/i);

    const firstId = String(firstEvents[0].data.lessonId);
    const savedTree = await getLessonRepository().get(firstId);
    expect(savedTree?.plan?.template).toBe("tree");
    expect(savedTree?.scene.template).toBe("tree");
    const treeHash = computeTopicHash({ topic: "How trees work" }, "tree");
    expect(savedTree?.topicHash).toBe(treeHash);
    expect(treeHash).not.toBe(computeTopicHash({ topic: "How trees work" }));

    const cookie = readCookie(first.headers.get("set-cookie"), VISITOR_COOKIE)!;
    const repeated = await POST(
      makeRequest(
        { input: "HOW TREES WORK", template: "tree" },
        { cookie: `${VISITOR_COOKIE}=${cookie}`, "x-forwarded-for": "203.0.113.73" },
      ),
    );
    const repeatedEvents = (await readSse(repeated)).events;
    expect(repeatedEvents[0].data).toMatchObject({ cached: true });
    expect(repeatedEvents.find((item) => item.event === "plan-ready")!.data.plan).toMatchObject({
      template: "tree",
    });
    expect(requests).toHaveLength(3);

    // Omitted template ("auto") hashes differently and generates a separate lesson.
    const auto = await POST(
      makeRequest(
        { input: "How trees work", template: "auto" },
        { cookie: `${VISITOR_COOKIE}=${cookie}`, "x-forwarded-for": "203.0.113.73" },
      ),
    );
    const autoEvents = (await readSse(auto)).events;
    expect(autoEvents[0].data).toMatchObject({ cached: false });
    expect(autoEvents.find((item) => item.event === "plan-ready")!.data.plan).toMatchObject({
      template: "architecture",
    });
    expect(requests).toHaveLength(6);

    const invalid = await POST(makeRequest({ input: "How trees work", template: "graph" }));
    expect(invalid.status).toBe(400);
    expect((await invalid.json()) as unknown).toMatchObject({ error: { code: "invalid_input" } });
    expect(requests).toHaveLength(6);
  });

  it("returns 400 before the provider for an unknown template", async () => {
    const response = await POST(makeRequest({ input: "Something", template: "network" }));
    expect(response.status).toBe(400);
    expect(requests).toHaveLength(0);
  });
});
