// @vitest-environment node
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST } from "@/app/api/lessons/[id]/follow-up/route";
import { buildAnswerPlan } from "@/lib/answers/plan";
import { MemoryKeyValueStore, setKeyValueStore } from "@/lib/cache";
import { createSseParser } from "@/lib/http/sse";
import {
  getLessonRepository,
  MemoryLessonRepository,
  setLessonRepository,
  type StoredLesson,
} from "@/lib/lessons/store";
import type { LessonTurn } from "@/lib/lessons/types";
import { readCookie, VISITOR_COOKIE } from "@/lib/lessons/visitor";
import { layoutScene, type PositionedScene } from "@/lib/scene/layout";
import type { Scene } from "@/lib/scene/schema";
import { validateScene } from "@/lib/scene/validate";
import { makeValidScene } from "../fixtures/scenes";
import { makeChapter } from "../fixtures/lesson-plan";

const NO_CHANGE_REPLY: MockReply = {
  kind: "json",
  content: JSON.stringify({ needsSceneChange: false, chapter: null }),
};

function retryChapter() {
  return makeChapter(
    "retry",
    [
      {
        id: "s7",
        title: "Retry a failed job",
        concept: "A failed job waits briefly and then moves back to the queue for another try.",
        craft: { visual: null, code: true },
        isFailure: false,
      },
    ],
    { heading: "Retry later" },
  );
}

function retryChangeReply(): MockReply {
  return {
    kind: "json",
    content: JSON.stringify({ needsSceneChange: true, chapter: retryChapter() }),
  };
}

type MockReply =
  | { kind: "json"; status?: number; content?: string; body?: unknown }
  | { kind: "sse"; chunks: string[]; status?: number };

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
const envBackup: Record<string, string | undefined> = {};

let baseScene: Scene;
let basePositioned: PositionedScene;
let baseTurn: LessonTurn;

function revisedWithRetryStep(base: Scene): Scene {
  const revised = structuredClone(base);
  revised.steps.push({
    id: "s7",
    title: "Retry a failed job",
    narration: "A failed job waits briefly and then moves back to the queue for another try.",
    why: "A short delay gives a temporary problem time to clear before the job is retried.",
    activeNodes: ["worker", "api"],
    packets: [{ edge: "worker-api", label: "retry scheduled", type: "success" }],
    code: {
      file: "worker.js",
      language: "js",
      source: "await queue.retry(job, { delay: 5000 });",
      highlight: [1],
    },
    answerSection: "retry",
  });
  return revised;
}

function droppedStepRevision(base: Scene): Scene {
  const revised = revisedWithRetryStep(base);
  revised.steps = revised.steps.filter((step) => step.id !== "s6");
  return revised;
}

async function seedLesson(id: string, scene: Scene, positioned: PositionedScene, turns: LessonTurn[], sessionId = "ses_stored_1") {
  const now = "2026-01-01T00:00:00.000Z";
  const record: StoredLesson = {
    id,
    topic: "How a tiny job queue works",
    material: null,
    scene,
    positioned,
    turns,
    sessionId,
    createdAt: now,
    updatedAt: now,
  };
  await getLessonRepository().insert(record);
}

function makeFollowUpRequest(id: string, body: unknown, validJson = true): Request {
  return new Request(`http://localhost/api/lessons/${id}/follow-up`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: validJson && typeof body !== "string" ? JSON.stringify(body) : String(body),
  });
}

function context(id: string) {
  return { params: Promise.resolve({ id }) };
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
      requests.push({
        headers: req.headers,
        body: raw ? (JSON.parse(raw) as RecordedRequest["body"]) : null,
      });
      const reply = replies.shift() ?? {
        kind: "json" as const,
        status: 500,
        body: { error: { message: "No mock reply" } },
      };
      if (reply.kind === "sse") {
        res.writeHead(reply.status ?? 200, { "Content-Type": "text/event-stream" });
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
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  process.env.AI_PROVIDER = "openai-compatible";
  process.env.AI_API_KEY = "test-key";
  process.env.AI_MODEL = "test-model";
  process.env.AI_BASE_URL = baseUrl;
  delete process.env.AI_USER_AGENT;

  baseScene = makeValidScene();
  basePositioned = await layoutScene(baseScene);
  baseTurn = {
    id: "turn-1",
    question: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    followUps: ["What happens when a job fails?"],
    sections: buildAnswerPlan(baseScene).map((section) => ({
      ...section,
      body: `Body for ${section.id}.`,
    })),
  };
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
  process.env.AI_BASE_URL = baseUrl;
  process.env.AI_MODEL = "test-model";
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

describe("POST /api/lessons/:id/follow-up", () => {
  it("adds new steps without changing existing ones, streams the answer, and saves the turn", async () => {
    await seedLesson("lesson-1", baseScene, basePositioned, [baseTurn]);
    const revised = revisedWithRetryStep(baseScene);
    expect(validateScene(revised).success).toBe(true);
    const followUp =
      "How are failed jobs retried without blocking new jobs?";
    replies = [
      retryChangeReply(),
      { kind: "json", content: JSON.stringify(revised) },
      {
        kind: "sse",
        chunks: [
          "[[SECTION:wrap-up]]A delayed retry gives a temporary outage time to clear.\n[[FOLLOWUPS]]\n- How many retries should be allowed?\n- What is exponential backoff?",
        ],
      },
    ];

    const response = await POST(makeFollowUpRequest("lesson-1", { question: followUp }), context("lesson-1"));
    expect(response.status).toBe(200);
    const { raw, events } = await readSse(response);
    expect(raw).not.toContain("test-key");

    expect(events[0]).toEqual({ event: "meta", data: { lessonId: "lesson-1", cached: false } });
    const names = events.map((item) => item.event);
    expect(names).toContain("plan-ready");
    expect(names).toContain("scene-ready");
    expect(names).toContain("answer-plan");
    expect(names).toContain("answer-done");
    expect(names[names.length - 1]).toBe("done");
    // A follow-up-added chapter is announced before the revised scene.
    expect(names.indexOf("plan-ready")).toBeLessThan(names.indexOf("scene-ready"));
    const planReady = events.find((item) => item.event === "plan-ready")!.data;
    expect((planReady.plan as { chapters: Array<{ id: string }> }).chapters.map((c) => c.id)).toEqual([
      "accept",
      "work",
      "failure",
      "wrap-up",
      "retry",
    ]);

    const stages = events.filter((item) => item.event === "progress").map((item) => item.data.stage);
    expect(stages).toContain("planning");
    expect(stages).toContain("building");
    expect(stages).toContain("checking");
    expect(stages).toContain("laying-out");
    expect(stages).toContain("answering");

    const ready = events.find((item) => item.event === "scene-ready")!.data;
    expect((ready.scene as { steps: unknown[] }).steps).toHaveLength(7);
    expect(ready.lessonId).toBe("lesson-1");

    const plan = events.find((item) => item.event === "answer-plan")!.data;
    expect(plan.turnIndex).toBe(1);
    expect((plan.sections as Array<{ id: string }>).map((section) => section.id)).toEqual([
      "accept",
      "work",
      "failure",
      "wrap-up",
      "retry",
    ]);

    const done = events.find((item) => item.event === "answer-done")!.data;
    expect(done.turnIndex).toBe(1);
    expect(done.sections).toEqual([
      {
        id: "wrap-up",
        heading: "Tell the client",
        stepIds: ["s4", "s5", "s6"],
        body: "A delayed retry gives a temporary outage time to clear.",
      },
    ]);
    expect(done.followUps).toEqual([
      "How many retries should be allowed?",
      "What is exponential backoff?",
    ]);
    expect(events[events.length - 1].data).toMatchObject({
      lessonId: "lesson-1",
      saved: true,
      diagramFailed: false,
    });

    expect(requests).toHaveLength(3);
    expect(requests[0].body?.stream).toBe(false);
    expect(requests[0].headers["x-opencode-session"]).toBeUndefined();
    expect(requests[0].headers.authorization).toBe("Bearer test-key");
    expect(requests[0].body?.model).toBe("test-model");
    expect(requests[0].body?.messages?.[0].content).toContain("follow-up");
    expect(requests[0].body?.messages?.[1].content).toContain(followUp);
    expect(requests[1].body?.stream).toBe(false);
    expect(requests[1].body?.messages?.[0].content).toContain("REVISION MODE");
    expect(requests[1].body?.messages?.[1].content).toContain("Current validated scene JSON");
    expect(requests[1].body?.messages?.[1].content).toContain(followUp);
    expect(requests[2].body?.stream).toBe(true);
    expect(requests[2].body?.messages?.[1].content).toContain("PREVIOUS EXPLANATION");
    expect(requests[2].body?.messages?.[1].content).toContain("Body for accept.");
    expect(requests[2].body?.messages?.[1].content).toContain(`THE READER'S FOLLOW-UP QUESTION:\n${followUp}`);

    const saved = await getLessonRepository().get("lesson-1");
    expect(saved?.scene.steps).toHaveLength(7);
    expect(saved?.scene.steps[6].id).toBe("s7");
    expect(saved?.plan?.chapters.map((chapter) => chapter.id)).toEqual([
      "accept",
      "work",
      "failure",
      "wrap-up",
      "retry",
    ]);
    expect(saved?.turns).toHaveLength(2);
    expect(saved?.turns[1].question).toBe(followUp);
    expect(saved?.turns[1].sections[0].id).toBe("wrap-up");
    expect(saved?.turns[0]).toEqual(baseTurn);
  });

  it("skips the scene revision call when no new steps are needed and still saves the answer", async () => {
    await seedLesson("lesson-2", baseScene, basePositioned, [baseTurn]);
    replies = [
      NO_CHANGE_REPLY,
      {
        kind: "sse",
        chunks: [
          "[[SECTION:work]]The worker keeps the database row small while it runs.\n[[FOLLOWUPS]]\n- How is the row locked?",
        ],
      },
    ];

    const response = await POST(
      makeFollowUpRequest("lesson-2", { question: "How does polling work?" }),
      context("lesson-2"),
    );
    const { events } = await readSse(response);
    const names = events.map((item) => item.event);
    expect(names).not.toContain("scene-ready");
    expect(names).not.toContain("plan-ready");
    expect(names).toContain("answer-plan");
    expect(events[events.length - 1].data).toMatchObject({ saved: true });
    // Fast path: only the follow-up planner JSON call and the streaming answer.
    expect(requests).toHaveLength(2);
    expect(requests[0].body?.stream).toBe(false);
    expect(requests[1].body?.stream).toBe(true);
    const progressMessages = events
      .filter((item) => item.event === "progress")
      .map((item) => String(item.data.message));
    expect(progressMessages).toContain("Answering with the current scene");

    const saved = await getLessonRepository().get("lesson-2");
    expect(saved?.scene).toEqual(baseScene);
    expect(saved?.turns).toHaveLength(2);
    expect(saved?.turns[1].sections[0]).toMatchObject({ id: "work", heading: "Worker loads the row" });
    expect(saved?.turns[1].followUps).toEqual(["How is the row locked?"]);
    expect(saved?.plan?.chapters.map((chapter) => chapter.id)).toEqual([
      "accept",
      "work",
      "failure",
      "wrap-up",
    ]);
  });

  it("creates a derived saved lesson when a follow-up starts from a hand-built example", async () => {
    replies = [
      NO_CHANGE_REPLY,
      {
        kind: "sse",
        chunks: [
          "[[SECTION:connection]]The URL matters because Redis runs as its own server process.\n[[FOLLOWUPS]]\n- Can one app use two Redis servers?",
        ],
      },
    ];

    const response = await POST(
      makeFollowUpRequest("example-redis", { question: "Why does Redis need a URL?" }),
      context("example-redis"),
    );
    const { events } = await readSse(response);
    const meta = events[0].data;
    const derivedId = String(meta.lessonId);
    expect(derivedId).not.toBe("example-redis");
    expect(derivedId).toMatch(/[0-9a-f-]{20,}/);
    const names = events.map((item) => item.event);
    expect(names).not.toContain("scene-ready");
    const plan = events.find((item) => item.event === "answer-plan")!.data;
    expect(plan.turnIndex).toBe(1);
    expect((plan.sections as unknown[]).length).toBe(6);
    const done = events.find((item) => item.event === "answer-done")!.data;
    expect((done.sections as Array<{ id: string }>)[0].id).toBe("connection");
    expect(events[events.length - 1].data).toMatchObject({ lessonId: derivedId, saved: true });

    const visitorId = readCookie(response.headers.get("set-cookie"), VISITOR_COOKIE);
    expect(visitorId).toMatch(/^[0-9a-f-]{36}$/);
    const saved = await getLessonRepository().get(derivedId);
    expect(saved?.ownerId).toBe(visitorId);
    expect((await getLessonRepository().listByOwner(visitorId!, 5)).map((e) => e.id)).toEqual([
      derivedId,
    ]);
    expect(saved?.turns).toHaveLength(2);
    expect(saved?.turns[0].question).toBeNull();
    expect(saved?.turns[0].sections.length).toBe(6);
    expect(saved?.plan?.chapters.length).toBe(6);
    expect(saved?.turns[1].question).toBe("Why does Redis need a URL?");
    expect(saved?.sourceExampleId).toBe("example-redis");
    expect(await getLessonRepository().get("example-redis")).toBeNull();

    // The follow-up prompt included the example's earlier written answer.
    const answerPrompt = requests[1].body?.messages?.[1].content ?? "";
    expect(answerPrompt).toContain("Why Redis needs a URL, a connection, and a password check");
    expect(requests[1].body?.messages?.[1].content).toContain("Why does Redis need a URL?");
  });

  it("answers from the current scene when the diagram cannot be revised", async () => {
    await seedLesson("lesson-3", baseScene, basePositioned, [baseTurn]);
    const dropped = droppedStepRevision(baseScene);
    replies = [
      retryChangeReply(),
      { kind: "json", content: JSON.stringify(dropped) },
      { kind: "json", content: JSON.stringify(dropped) },
      { kind: "json", content: JSON.stringify(dropped) },
      {
        kind: "sse",
        chunks: [
          "[[SECTION:work]]Retries are handled by scheduling the job again after a delay.\n[[FOLLOWUPS]]\n- What delay is typical?",
        ],
      },
    ];

    const response = await POST(
      makeFollowUpRequest("lesson-3", { question: "How are retries scheduled?" }),
      context("lesson-3"),
    );
    const { events } = await readSse(response);
    const names = events.map((item) => item.event);
    expect(names).not.toContain("scene-ready");
    expect(names).not.toContain("plan-ready");
    expect(names).toContain("answer-plan");
    const progressMessages = events
      .filter((item) => item.event === "progress")
      .map((item) => String(item.data.message));
    expect(progressMessages).toContain("Answering with the current scene");
    expect(events[events.length - 1].data).toMatchObject({ saved: true });

    expect(requests).toHaveLength(5);
    const saved = await getLessonRepository().get("lesson-3");
    expect(saved?.scene).toEqual(baseScene);
    expect(saved?.plan?.chapters.map((chapter) => chapter.id)).toEqual([
      "accept",
      "work",
      "failure",
      "wrap-up",
    ]);
    expect(saved?.turns).toHaveLength(2);
    expect(saved?.turns[1].sections[0].id).toBe("work");
  });

  it("reports a provider failure on revision and leaves the lesson untouched", async () => {
    await seedLesson("lesson-4", baseScene, basePositioned, [baseTurn]);
    replies = [
      retryChangeReply(),
      { kind: "json", status: 401, body: { error: { message: "invalid api key test-key" } } },
    ];

    const response = await POST(
      makeFollowUpRequest("lesson-4", { question: "Why does the worker poll?" }),
      context("lesson-4"),
    );
    const { raw, events } = await readSse(response);
    expect(raw).not.toContain("test-key");
    const error = events.find((item) => item.event === "error")!.data;
    expect(error).toMatchObject({ scope: "generation", code: "auth", retryable: false });
    expect(events[events.length - 1].data).toMatchObject({ saved: false });
    expect(requests).toHaveLength(2);

    const saved = await getLessonRepository().get("lesson-4");
    expect(saved?.turns).toHaveLength(1);
    expect(saved?.scene).toEqual(baseScene);
  });

  it("returns 404 for an unknown lesson and 400 for invalid requests without calling the provider", async () => {
    const missing = await POST(
      makeFollowUpRequest("does-not-exist", { question: "Why does this happen?" }),
      context("does-not-exist"),
    );
    expect(missing.status).toBe(404);
    expect((await missing.json()).error.code).toBe("not_found");

    const tooShort = await POST(
      makeFollowUpRequest("anything", { question: "?" }),
      context("anything"),
    );
    expect(tooShort.status).toBe(400);
    expect((await tooShort.json()).error.code).toBe("invalid_input");

    const tooLong = await POST(
      makeFollowUpRequest("anything", { question: "x".repeat(501) }),
      context("anything"),
    );
    expect(tooLong.status).toBe(400);

    const badJson = await POST(makeFollowUpRequest("anything", "{oops", false), context("anything"));
    expect(badJson.status).toBe(400);
    expect(requests).toHaveLength(0);
  });
});
