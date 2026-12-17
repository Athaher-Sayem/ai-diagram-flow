import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LessonEvent } from "@/lib/lessons/events";
import { lessonPlanAnswerSections, type LessonPlan } from "@/lib/lessons/plan";
import type { ClientLesson, LessonTurn } from "@/lib/lessons/types";
import { makeChapter, makeValidPlan } from "../fixtures/lesson-plan";
import { TINY_POSITIONED, TINY_SCENE } from "../fixtures/positioned-scene";

type Script = { events: LessonEvent[]; error?: Error };

const mocks = vi.hoisted(() => ({
  lessonScripts: [] as Script[],
  followUpScripts: [] as Script[],
  active: "lesson" as "lesson" | "follow-up",
  postLessonStream: vi.fn(),
  postFollowUpStream: vi.fn(),
  shareLesson: vi.fn(),
}));

vi.mock("@/lib/client/lesson-stream", () => {
  class LessonHttpError extends Error {
    readonly status: number;
    constructor(status: number, message: string) {
      super(message);
      this.name = "LessonHttpError";
      this.status = status;
    }
  }
  return {
    LessonHttpError,
    errorMessageFromResponse: vi.fn(async () => "error"),
    postLessonStream: mocks.postLessonStream,
    postFollowUpStream: mocks.postFollowUpStream,
    consumeLessonStream: vi.fn(async (_response: Response, onEvent: (event: LessonEvent) => void) => {
      const queue = mocks.active === "follow-up" ? mocks.followUpScripts : mocks.lessonScripts;
      const script = queue.length > 1 ? queue.shift() : queue[0];
      if (!script) return;
      for (const event of script.events) onEvent(event);
      if (script.error) throw script.error;
    }),
  };
});

vi.mock("@/lib/client/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/client/api")>();
  return { ...actual, shareLesson: mocks.shareLesson };
});

import { LessonHttpError } from "@/lib/client/lesson-stream";
import { useLessonSession } from "@/components/lesson/useLessonSession";

function ev<K extends LessonEvent["event"]>(
  event: K,
  data: Extract<LessonEvent, { event: K }>["data"],
): LessonEvent {
  return { event, data } as LessonEvent;
}

const TINY_PLAN = [
  { id: "intro", heading: "Queue the job", stepIds: ["s1", "s2"] },
  { id: "work", heading: "Check progress", stepIds: ["s3", "s4"] },
  { id: "wrap-up", heading: "Retry safely", stepIds: ["s5", "s6"] },
];
const TINY_SECTIONS = TINY_PLAN.map((section) => ({ ...section, body: `Body for ${section.id}` }));
const PLAN = makeValidPlan();
const PLAN_SECTIONS = lessonPlanAnswerSections(PLAN);
const PLAN_TURN_SECTIONS = PLAN_SECTIONS.map((section) => ({
  ...section,
  body: `Prose for ${section.id}`,
}));

function legacySuccessScript(lessonId: string): Script {
  return {
    events: [
      ev("meta", { lessonId, cached: false }),
      ev("progress", { stage: "planning", message: "Planning chapters and checkpoints" }),
      ev("scene-ready", { lessonId, scene: TINY_SCENE, positioned: TINY_POSITIONED }),
      ev("answer-plan", { turnIndex: 0, sections: TINY_PLAN }),
      ev("answer-delta", { turnIndex: 0, sectionId: "intro", delta: "Partial intro" }),
      ev("answer-done", { turnIndex: 0, followUps: ["What next?"], sections: TINY_SECTIONS }),
      ev("done", { lessonId, saved: true, cached: false, diagramFailed: false }),
    ],
  };
}

function planFirstScript(lessonId: string): Script {
  return {
    events: [
      ev("meta", { lessonId, cached: true }),
      ev("progress", { stage: "planning", message: "Planning chapters and key ideas" }),
      ev("plan-ready", { plan: PLAN }),
      ev("answer-plan", { turnIndex: 0, sections: PLAN_SECTIONS }),
      ev("answer-delta", { turnIndex: 0, sectionId: "overview", delta: "Streamed before scene" }),
      ev("scene-ready", { lessonId, scene: TINY_SCENE, positioned: TINY_POSITIONED }),
      ev("answer-done", {
        turnIndex: 0,
        followUps: ["Plan follow-up?"],
        sections: PLAN_TURN_SECTIONS,
      }),
      ev("done", { lessonId, saved: true, cached: true, diagramFailed: false }),
    ],
  };
}

function initialTurnForPlan(plan: LessonPlan): LessonTurn {
  return {
    id: "turn-initial",
    question: null,
    sections: plan.chapters.map((chapter) => ({
      id: chapter.id,
      heading: chapter.heading,
      stepIds: chapter.stepIds,
      body: `Initial prose for ${chapter.id}`,
    })),
    followUps: ["A suggested question?"],
  };
}

function initialLesson(overrides: Partial<ClientLesson> = {}): ClientLesson {
  return {
    id: "example-redis",
    topic: "Example topic",
    positioned: TINY_POSITIONED,
    turns: [initialTurnForPlan(PLAN)],
    plan: PLAN,
    isExample: true,
    saved: false,
    ...overrides,
  };
}

let clipboardWrite: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.lessonScripts = [];
  mocks.followUpScripts = [];
  mocks.active = "lesson";
  mocks.postLessonStream.mockImplementation(async () => {
    mocks.active = "lesson";
    return {} as Response;
  });
  mocks.postFollowUpStream.mockImplementation(async () => {
    mocks.active = "follow-up";
    return {} as Response;
  });
  mocks.shareLesson.mockResolvedValue({ shareId: "abc123XYZ_-", path: "/s/abc123XYZ_-" });
  clipboardWrite = vi.fn(async () => undefined);
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: clipboardWrite },
    configurable: true,
  });
});

describe("useLessonSession creation", () => {
  it("streams a legacy event sequence, saves, replaces the URL and shares", async () => {
    mocks.lessonScripts = [legacySuccessScript("gen-1")];
    const onPathChange = vi.fn();
    const { result } = renderHook(() =>
      useLessonSession({
        initialLesson: null,
        pathMode: "creating",
        autoStart: { topic: "Generate me", template: "sequence" },
        onPathChange,
      }),
    );

    await waitFor(() => expect(result.current.lesson?.saved).toBe(true));
    expect(mocks.postLessonStream).toHaveBeenCalledWith(
      "Generate me",
      expect.any(AbortSignal),
      "sequence",
    );
    expect(result.current.lesson?.id).toBe("gen-1");
    expect(result.current.lesson?.positioned).toBe(TINY_POSITIONED);
    expect(result.current.lesson?.turns).toHaveLength(1);
    expect(result.current.lesson?.turns[0].sections[1].body).toBe("Body for work");
    expect(result.current.generation.status).toBe("building");
    expect(result.current.answer.initialStreaming).toBe(false);
    expect(result.current.answer.initialError).toBeNull();
    expect(result.current.savedVersion).toBe(1);
    expect(onPathChange).toHaveBeenCalledWith("/lessons/gen-1");

    await act(async () => {
      await result.current.actions.share();
    });
    expect(mocks.shareLesson).toHaveBeenCalledWith("gen-1");
    expect(clipboardWrite).toHaveBeenCalledWith(
      `${window.location.origin}/s/abc123XYZ_-`,
    );
    expect(result.current.shareState).toEqual({
      status: "copied",
      url: `${window.location.origin}/s/abc123XYZ_-`,
    });
    expect(result.current.lesson?.shareId).toBe("abc123XYZ_-");
  });

  it("handles plan-first events with prose streaming before the scene and cached flag", async () => {
    mocks.lessonScripts = [planFirstScript("plan-1")];
    const onPathChange = vi.fn();
    const { result } = renderHook(() =>
      useLessonSession({
        initialLesson: null,
        pathMode: "creating",
        autoStart: { topic: "Plan me", template: "auto" },
        onPathChange,
      }),
    );
    await waitFor(() => expect(result.current.lesson?.saved).toBe(true));
    expect(result.current.lesson?.plan).toEqual(PLAN);
    expect(result.current.lesson?.cached).toBe(true);
    expect(result.current.lesson?.turns).toHaveLength(1);
    expect(result.current.lesson?.turns[0].sections).toHaveLength(3);
    expect(result.current.lesson?.turns[0].sections[0].body).toBe("Prose for overview");
    expect(result.current.lesson?.turns[0].followUps).toEqual(["Plan follow-up?"]);
    expect(result.current.answer.initialStreaming).toBe(false);
    expect(onPathChange).toHaveBeenCalledWith("/lessons/plan-1");
  });

  it("stops with an actionable error when the stream ends after the plan but before a scene", async () => {
    mocks.lessonScripts = [
      {
        events: [
          ev("meta", { lessonId: "cut-1", cached: false }),
          ev("plan-ready", { plan: PLAN }),
          ev("answer-plan", { turnIndex: 0, sections: PLAN_SECTIONS }),
          ev("answer-delta", { turnIndex: 0, sectionId: "overview", delta: "Half" }),
        ],
      },
    ];
    const { result } = renderHook(() =>
      useLessonSession({
        initialLesson: null,
        pathMode: "creating",
        autoStart: { topic: "Cut off", template: "auto" },
      }),
    );
    await waitFor(() => expect(result.current.generation.status).toBe("error"));
    expect(result.current.generation.error).toMatchObject({
      code: "empty_stream",
      retryable: true,
      message: "The lesson stream ended before the diagram was ready. Please try again.",
    });
    expect(result.current.lesson?.plan).toEqual(PLAN);
    expect(result.current.answer.initialStreaming).toBe(false);
  });

  it("reports answer errors while keeping the scene and supports answer stream cut-off", async () => {
    mocks.lessonScripts = [
      {
        events: [
          ev("meta", { lessonId: "ans-1", cached: false }),
          ev("scene-ready", { lessonId: "ans-1", scene: TINY_SCENE, positioned: TINY_POSITIONED }),
          ev("answer-plan", { turnIndex: 0, sections: TINY_PLAN }),
          ev("error", { scope: "answer", message: "The written answer failed.", code: "upstream", retryable: true }),
          ev("done", { lessonId: "ans-1", saved: false }),
        ],
      },
    ];
    const { result } = renderHook(() =>
      useLessonSession({
        initialLesson: null,
        pathMode: "creating",
        autoStart: { topic: "Answer error", template: "auto" },
      }),
    );
    await waitFor(() =>
      expect(result.current.answer.initialError).toBe("The written answer failed."),
    );
    expect(result.current.lesson?.positioned).toBe(TINY_POSITIONED);
    expect(result.current.lesson?.saved).toBe(false);

    mocks.lessonScripts = [
      {
        events: [
          ev("meta", { lessonId: "ans-2", cached: false }),
          ev("scene-ready", { lessonId: "ans-2", scene: TINY_SCENE, positioned: TINY_POSITIONED }),
          ev("answer-plan", { turnIndex: 0, sections: TINY_PLAN }),
          ev("answer-delta", { turnIndex: 0, sectionId: "intro", delta: "Halfway" }),
        ],
      },
    ];
    act(() => result.current.actions.startGeneration("Answer cut", "auto"));
    await waitFor(() =>
      expect(result.current.answer.initialError).toBe(
        "The answer stream ended before it finished. Please try again.",
      ),
    );
  });

  it("surfaces generation errors, HTTP rate limits, network failures and retries", async () => {
    mocks.lessonScripts = [
      {
        events: [
          ev("meta", { lessonId: "err-1", cached: false }),
          ev("error", { scope: "generation", message: "The provider is busy.", code: "rate_limit", retryable: true }),
          ev("done", { lessonId: "err-1", saved: false }),
        ],
      },
      legacySuccessScript("retry-ok"),
    ];
    const onPathChange = vi.fn();
    const { result } = renderHook(() =>
      useLessonSession({
        initialLesson: null,
        pathMode: "creating",
        autoStart: { topic: "First topic", template: "loop" },
        onPathChange,
      }),
    );
    await waitFor(() => expect(result.current.generation.status).toBe("error"));
    expect(result.current.generation.error).toMatchObject({
      topic: "First topic",
      message: "The provider is busy.",
      code: "rate_limit",
      retryable: true,
    });
    expect(result.current.lesson?.plan).toBeNull();

    act(() => result.current.actions.startGeneration("Second topic", "tree"));
    await waitFor(() => expect(result.current.lesson?.saved).toBe(true));
    expect(mocks.postLessonStream).toHaveBeenLastCalledWith(
      "Second topic",
      expect.any(AbortSignal),
      "tree",
    );
    expect(result.current.generation.error).toBeNull();

    mocks.postLessonStream.mockRejectedValueOnce(new LessonHttpError(429, "Slow down"));
    act(() => result.current.actions.startGeneration("Limited", "auto"));
    await waitFor(() => expect(result.current.generation.error?.message).toBe("Slow down"));
    expect(result.current.generation.error).toMatchObject({ code: "request_failed", retryable: true });

    mocks.postLessonStream.mockRejectedValueOnce(new Error("offline"));
    act(() => result.current.actions.startGeneration("Offline", "auto"));
    await waitFor(() =>
      expect(result.current.generation.error?.message).toBe(
        "Could not reach the server. Check your connection and try again.",
      ),
    );
    expect(result.current.generation.error?.code).toBe("network");
  });

  it("keeps a diagram-error fallback available while the written answer streams", async () => {
    mocks.lessonScripts = [
      {
        events: [
          ev("meta", { lessonId: "fb-1", cached: false }),
          ev("plan-ready", { plan: PLAN }),
          ev("diagram-error", { message: "The scene did not pass validation." }),
          ev("answer-plan", { turnIndex: 0, sections: PLAN_SECTIONS }),
          ev("answer-done", { turnIndex: 0, followUps: [], sections: PLAN_TURN_SECTIONS }),
          ev("done", { lessonId: "fb-1", saved: false, diagramFailed: true }),
        ],
      },
    ];
    const onPathChange = vi.fn();
    const { result } = renderHook(() =>
      useLessonSession({
        initialLesson: null,
        pathMode: "creating",
        autoStart: { topic: "Broken diagram", template: "auto" },
        onPathChange,
      }),
    );
    await waitFor(() => expect(result.current.answer.initialStreaming).toBe(false));
    await waitFor(() => expect(result.current.lesson?.turns).toHaveLength(1));
    expect(result.current.generation.status).toBe("diagram-failed");
    expect(result.current.generation.diagramError).toContain("did not pass validation");
    expect(result.current.lesson?.positioned).toBeNull();
    expect(result.current.lesson?.saved).toBe(false);
    expect(onPathChange).not.toHaveBeenCalled();
  });
});

describe("useLessonSession follow-ups and sharing", () => {
  it("updates a derived example to a saved lesson and appends the follow-up chapter", async () => {
    const followUpChapter = makeChapter("eviction", [
      { id: "s7", title: "Evict an entry", craft: { visual: "kv", code: false } },
    ]);
    const extendedPlan: LessonPlan = {
      ...PLAN,
      chapters: [...PLAN.chapters, followUpChapter],
    };
    mocks.followUpScripts = [
      {
        events: [
          ev("meta", { lessonId: "derived-1", cached: false }),
          ev("progress", { stage: "planning", message: "Checking whether the diagram needs an update" }),
          ev("plan-ready", { plan: extendedPlan }),
          ev("scene-ready", { lessonId: "derived-1", scene: TINY_SCENE, positioned: TINY_POSITIONED }),
          ev("answer-plan", { turnIndex: 1, sections: lessonPlanAnswerSections(extendedPlan) }),
          ev("answer-delta", { turnIndex: 1, sectionId: "eviction", delta: "Eviction prose." }),
          ev("answer-done", {
            turnIndex: 1,
            followUps: ["What is LRU?"],
            sections: [
              { id: "eviction", heading: followUpChapter.heading, stepIds: followUpChapter.stepIds, body: "Eviction prose." },
            ],
          }),
          ev("done", { lessonId: "derived-1", saved: true, diagramFailed: false }),
        ],
      },
    ];
    const onPathChange = vi.fn();
    const { result } = renderHook(() =>
      useLessonSession({
        initialLesson: initialLesson(),
        pathMode: "example",
        onPathChange,
      }),
    );
    expect(result.current.lesson?.isExample).toBe(true);

    act(() => result.current.actions.startFollowUp("What about eviction?"));
    await waitFor(() => expect(result.current.lesson?.id).toBe("derived-1"));
    expect(mocks.postFollowUpStream).toHaveBeenCalledWith(
      "example-redis",
      "What about eviction?",
      expect.any(AbortSignal),
    );
    expect(result.current.lesson?.isExample).toBe(false);
    expect(result.current.lesson?.saved).toBe(true);
    expect(result.current.lesson?.plan?.chapters).toHaveLength(4);
    expect(result.current.lesson?.turns).toHaveLength(2);
    expect(result.current.lesson?.turns[1].question).toBe("What about eviction?");
    expect(result.current.answer.followUpPending).toBe(false);
    expect(result.current.answer.followUpError).toBeNull();
    expect(onPathChange).toHaveBeenCalledWith("/lessons/derived-1");
    expect(result.current.savedVersion).toBe(1);
  });

  it("restores the previous plan and removes the incomplete turn when a follow-up fails, then retries", async () => {
    const eviction = makeChapter("eviction", [{ id: "s7", title: "Evict an entry" }]);
    const extendedPlan: LessonPlan = { ...PLAN, chapters: [...PLAN.chapters, eviction] };
    mocks.followUpScripts = [
      {
        events: [
          ev("meta", { lessonId: "example-redis", cached: false }),
          ev("plan-ready", { plan: extendedPlan }),
          ev("answer-plan", { turnIndex: 1, sections: lessonPlanAnswerSections(extendedPlan) }),
          ev("answer-delta", { turnIndex: 1, sectionId: "eviction", delta: "Half" }),
          ev("error", { scope: "answer", message: "The follow-up failed.", code: "rate_limit", retryable: true }),
          ev("done", { lessonId: "example-redis", saved: false }),
        ],
      },
      {
        events: [
          ev("meta", { lessonId: "example-redis", cached: false }),
          ev("answer-plan", { turnIndex: 1, sections: PLAN_SECTIONS }),
          ev("answer-done", {
            turnIndex: 1,
            followUps: [],
            sections: [
              { id: "overview", heading: "Overview", stepIds: ["overview-s1"], body: "Retried answer." },
            ],
          }),
          ev("done", { lessonId: "example-redis", saved: false, diagramFailed: false }),
        ],
      },
    ];
    const { result } = renderHook(() =>
      useLessonSession({ initialLesson: initialLesson(), pathMode: "example" }),
    );
    act(() => result.current.actions.startFollowUp("What about eviction?"));
    await waitFor(() =>
      expect(result.current.answer.followUpError).toBe("The follow-up failed."),
    );
    expect(result.current.lesson?.plan?.chapters).toHaveLength(3);
    expect(result.current.lesson?.turns).toHaveLength(1);
    expect(result.current.answer.lastFollowUpQuestion).toBe("What about eviction?");
    expect(result.current.answer.followUpPending).toBe(false);

    act(() => result.current.answer.onRetryFollowUp());
    await waitFor(() => expect(result.current.lesson?.turns).toHaveLength(2));
    expect(result.current.answer.followUpError).toBeNull();
    expect(mocks.postFollowUpStream).toHaveBeenCalledTimes(2);
    expect(mocks.postFollowUpStream).toHaveBeenLastCalledWith(
      "example-redis",
      "What about eviction?",
      expect.any(AbortSignal),
    );
  });

  it("reports follow-up stream cut-offs and HTTP/network errors, and restores state", async () => {
    mocks.followUpScripts = [
      {
        events: [
          ev("meta", { lessonId: "example-redis", cached: false }),
          ev("answer-plan", { turnIndex: 1, sections: PLAN_SECTIONS }),
          ev("answer-delta", { turnIndex: 1, sectionId: "overview", delta: "Partial" }),
        ],
      },
      { events: [] },
      { events: [] },
    ];
    const { result } = renderHook(() =>
      useLessonSession({ initialLesson: initialLesson(), pathMode: "example" }),
    );
    act(() => result.current.actions.startFollowUp("Cut off question?"));
    await waitFor(() =>
      expect(result.current.answer.followUpError).toBe(
        "The follow-up stream ended before the answer finished. Please try again.",
      ),
    );
    expect(result.current.lesson?.turns).toHaveLength(1);

    mocks.postFollowUpStream.mockRejectedValueOnce(new LessonHttpError(404, "Lesson gone"));
    act(() => result.current.actions.startFollowUp("Missing lesson?"));
    await waitFor(() => expect(result.current.answer.followUpError).toBe("Lesson gone"));
    expect(result.current.lesson?.turns).toHaveLength(1);

    mocks.postFollowUpStream.mockRejectedValueOnce(new Error("offline"));
    act(() => result.current.answer.onRetryFollowUp());
    await waitFor(() =>
      expect(result.current.answer.followUpError).toBe(
        "Could not reach the server. Check your connection and try again.",
      ),
    );
    // Failed follow-ups restore the plan unchanged.
    expect(result.current.lesson?.plan).toEqual(PLAN);
  });

  it("exposes share failures and ignores follow-ups in read-only shared mode", async () => {
    mocks.shareLesson.mockRejectedValueOnce(new Error("Sharing is offline."));
    const { result, rerender } = renderHook(
      ({ readOnly }) =>
        useLessonSession({
          initialLesson: initialLesson({ saved: true, isExample: false }),
          pathMode: readOnly ? "shared" : "saved",
          readOnly,
        }),
      { initialProps: { readOnly: false } },
    );

    await act(async () => {
      await result.current.actions.share();
    });
    expect(result.current.shareState).toEqual({ status: "error", message: "Sharing is offline." });

    rerender({ readOnly: true });
    act(() => result.current.actions.startFollowUp("Should be ignored?"));
    expect(mocks.postFollowUpStream).not.toHaveBeenCalled();
    expect(result.current.lesson?.turns).toHaveLength(1);

    const sharedReadOnly = renderHook(() =>
      useLessonSession({
        initialLesson: initialLesson({ saved: true, isExample: false }),
        pathMode: "shared",
        readOnly: true,
      }),
    );
    await act(async () => {
      await sharedReadOnly.result.current.actions.share();
    });
    expect(mocks.shareLesson).toHaveBeenCalledTimes(1);
  });

  it("ignores follow-up questions shorter than 3 characters", () => {
    const { result } = renderHook(() =>
      useLessonSession({
        initialLesson: initialLesson({ saved: true, isExample: false }),
        pathMode: "saved",
      }),
    );
    act(() => result.current.actions.startFollowUp("no"));
    expect(mocks.postFollowUpStream).not.toHaveBeenCalled();
    expect(result.current.answer.followUpPending).toBe(false);
  });
});
