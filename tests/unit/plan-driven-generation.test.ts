// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { generateAnswer } from "@/lib/ai/answer-generator";
import { generateValidatedScene, type SceneProgressEvent } from "@/lib/ai/scene-generator";
import {
  LlmProviderError,
  type LlmProvider,
  type LlmRequest,
} from "@/lib/ai/provider";
import type { LessonTurn } from "@/lib/lessons/types";
import {
  appendChapterToPlan,
  buildLegacyLessonPlan,
  lessonPlanAnswerSections,
} from "@/lib/lessons/plan";
import type { Scene } from "@/lib/scene/schema";
import { makeChapter, makeValidPlan } from "../fixtures/lesson-plan";
import { makeValidScene } from "../fixtures/scenes";

function makeProvider(replies: Array<{ content?: string; error?: unknown }>) {
  const calls: LlmRequest[] = [];
  const generateJson = vi.fn(async (request: LlmRequest) => {
    calls.push(request);
    const next = replies.shift();
    if (!next) throw new LlmProviderError("upstream", "No mock reply left.");
    if (next.error) throw next.error;
    return next.content ?? "";
  });
  const provider: LlmProvider = {
    name: "fake",
    generateJson,
    async *streamText() {
      yield "";
    },
  };
  return { provider, calls };
}

const INITIAL_TURN: LessonTurn = {
  id: "turn-initial",
  question: null,
  sections: [
    { id: "accept", heading: "Accept the job", stepIds: ["s1"], body: "Accept body." },
    { id: "work", heading: "Worker loads the row", stepIds: ["s2"], body: "Work body." },
    { id: "failure", heading: "The worker hits an error", stepIds: ["s3"], body: "Failure body." },
    { id: "wrap-up", heading: "Tell the client and retry", stepIds: ["s4", "s5", "s6"], body: "Wrap body." },
  ],
  followUps: [],
};

const input = { topic: "How a tiny job queue works", material: null };

function legacyPlanFor(scene: Scene) {
  return buildLegacyLessonPlan({ scene, turns: [INITIAL_TURN] });
}

describe("plan-driven scene generation", () => {
  it("builds a conforming scene from the plan without emitting a duplicate planning stage", async () => {
    const scene = makeValidScene();
    const plan = legacyPlanFor(scene);
    const { provider, calls } = makeProvider([{ content: JSON.stringify(scene) }]);
    const progress: SceneProgressEvent[] = [];

    const outcome = await generateValidatedScene({
      provider,
      input,
      sessionId: "ses_plan_scene",
      plan,
      onProgress: (event) => progress.push(event),
    });

    expect(outcome.ok).toBe(true);
    expect(calls).toHaveLength(1);
    const prompt = calls[0].messages[0].content;
    expect(prompt).toContain("Accept the job");
    expect(prompt).toContain("architecture");
    expect(prompt).toContain(plan.chapters[0].steps[0].id);
    expect(progress.map((event) => event.stage)).toEqual(["building", "checking", "laying-out"]);
    expect(calls[0].system).toMatch(/LESSON PLAN|plan/i);
  });

  it("repairs a scene that does not conform to the plan and includes the conformance error", async () => {
    const scene = makeValidScene();
    const plan = legacyPlanFor(scene);
    const missingVisual = structuredClone(scene);
    delete missingVisual.steps[0].visual;
    const { provider, calls } = makeProvider([
      { content: JSON.stringify(missingVisual) },
      { content: JSON.stringify(scene) },
    ]);

    const outcome = await generateValidatedScene({
      provider,
      input,
      sessionId: "ses_conform",
      plan,
      retryDelayMs: 0,
    });

    expect(outcome.ok).toBe(true);
    if (outcome.ok) expect(outcome.attempts).toBe(2);
    expect(calls).toHaveLength(2);
    const repairMessage = calls[1].messages[calls[1].messages.length - 1].content;
    expect(repairMessage).toMatch(/headers/i);
    expect(repairMessage).toMatch(/visual block/i);
  });

  it("runs one self-review polish pass when deterministic craft issues are found", async () => {
    const scene = makeValidScene();
    const plan = legacyPlanFor(scene);
    const shortCodeScene = structuredClone(scene);
    shortCodeScene.steps[0].code!.source = "x=1";
    const { provider, calls } = makeProvider([
      { content: JSON.stringify(shortCodeScene) },
      { content: JSON.stringify(scene) },
    ]);

    const outcome = await generateValidatedScene({
      provider,
      input,
      sessionId: "ses_craft",
      plan,
      retryDelayMs: 0,
    });

    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.scene.steps[0].code?.source).toContain("queue.add");
      expect(outcome.attempts).toBe(2);
    }
    expect(calls).toHaveLength(2);
    const reviewMessage = calls[1].messages[calls[1].messages.length - 1].content;
    expect(reviewMessage).toMatch(/code snippet/i);
  });

  it("keeps the first valid scene when the self-review reply is invalid", async () => {
    const scene = makeValidScene();
    const plan = legacyPlanFor(scene);
    const shortCodeScene = structuredClone(scene);
    shortCodeScene.steps[0].code!.source = "x=1";
    const { provider, calls } = makeProvider([
      { content: JSON.stringify(shortCodeScene) },
      { content: "not json at all" },
    ]);

    const outcome = await generateValidatedScene({
      provider,
      input,
      sessionId: "ses_craft_fallback",
      plan,
      retryDelayMs: 0,
    });

    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.scene.steps[0].code?.source).toBe("x=1");
      expect(outcome.attempts).toBe(2);
    }
    expect(calls).toHaveLength(2);
  });

  it("generates a revised scene from an extended plan and new chapter", async () => {
    const scene = makeValidScene();
    const plan = legacyPlanFor(scene);
    const newChapter = makeChapter("deep-dive", [
      { id: "s7", title: "Deep dive step", craft: { visual: "kv", code: false } },
    ]);
    const appended = appendChapterToPlan(plan, newChapter);
    expect(appended.ok).toBe(true);
    if (!appended.ok) return;
    const revisedScene = structuredClone(scene);
    revisedScene.steps.push({
      id: "s7",
      title: "Deep dive step",
      narration: "An extra step explains the deep dive with concrete detail.",
      why: "The follow-up needs its own visible step.",
      activeNodes: ["api"],
      visual: { type: "kv", title: "Deep dive · example", entries: [{ key: "k", value: "v" }] },
      answerSection: "deep-dive",
    });
    const { provider, calls } = makeProvider([{ content: JSON.stringify(revisedScene) }]);

    const outcome = await generateValidatedScene({
      provider,
      input,
      sessionId: "ses_revise",
      mode: "revise",
      baseScene: scene,
      plan: appended.plan,
      newChapter,
      question: "What happens during a deep dive?",
      retryDelayMs: 0,
    });

    expect(outcome.ok).toBe(true);
    expect(calls).toHaveLength(1);
    const prompt = calls[0].messages[0].content;
    expect(prompt).toContain("Chapter deep-dive");
    expect(prompt).toContain("Deep dive step");
    expect(prompt).toContain("What happens during a deep dive?");
    expect(calls[0].system).toMatch(/REVISION MODE/i);
  });

  it("repairs a revision that drops the planned new chapter step", async () => {
    const scene = makeValidScene();
    const plan = legacyPlanFor(scene);
    const newChapter = makeChapter("deep-dive", [
      { id: "s7", title: "Deep dive step", craft: { visual: "kv", code: false } },
    ]);
    const appended = appendChapterToPlan(plan, newChapter);
    expect(appended.ok).toBe(true);
    if (!appended.ok) return;
    const revisedScene = structuredClone(scene);
    revisedScene.steps.push({
      id: "s7",
      title: "Deep dive step",
      narration: "An extra step explains the deep dive with concrete detail.",
      why: "The follow-up needs its own visible step.",
      activeNodes: ["api"],
      visual: { type: "kv", title: "Deep dive · example", entries: [{ key: "k", value: "v" }] },
      answerSection: "deep-dive",
    });
    const { provider, calls } = makeProvider([
      { content: JSON.stringify(scene) },
      { content: JSON.stringify(revisedScene) },
    ]);

    const outcome = await generateValidatedScene({
      provider,
      input,
      sessionId: "ses_revise_repair",
      mode: "revise",
      baseScene: scene,
      plan: appended.plan,
      newChapter,
      question: "What happens during a deep dive?",
      retryDelayMs: 0,
    });

    expect(outcome.ok).toBe(true);
    expect(calls).toHaveLength(2);
    expect(calls[1].messages[calls[1].messages.length - 1].content).toMatch(/s7|deep-dive/);
  });
});

describe("plan-aware answer generation", () => {
  const plan = makeValidPlan();

  function makeStreamProvider(answerText: string) {
    const calls: LlmRequest[] = [];
    const provider: LlmProvider = {
      name: "fake-stream",
      generateJson: async () => "",
      async *streamText(request: LlmRequest) {
        calls.push(request);
        yield answerText;
      },
    };
    return { provider, calls };
  }

  it("includes chapter headings, takeaways and planned steps in the initial answer prompt", async () => {
    const answerText = [
      "[[SECTION:overview]]Overview body with a clear explanation.",
      "[[SECTION:flow]]Flow body with a clear explanation.",
      "[[SECTION:failure]]Failure body with a clear explanation.",
      "[[FOLLOWUPS]]",
      "- What happens next?",
      "- Why does it matter?",
      "- How is it bounded?",
    ].join("\n");
    const { provider, calls } = makeStreamProvider(answerText);
    const outcome = await generateAnswer({
      provider,
      sessionId: "ses_answer_plan",
      mode: "initial",
      topic: "How caches work",
      material: null,
      scene: null,
      plan: lessonPlanAnswerSections(plan),
      lessonPlan: plan,
    });

    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.sections.map((section) => section.id)).toEqual([
        "overview",
        "flow",
        "failure",
      ]);
    }
    const prompt = calls[0].messages[0].content;
    expect(prompt).toContain("Chapter overview");
    expect(prompt).toContain("Key takeaway for chapter overview.");
    expect(prompt).toContain("Explain overview-s1");
    expect(prompt).toContain("Checkpoint");
  });

  it("includes an extended chapter in the follow-up answer prompt and accepts only its section", async () => {
    const extended = {
      ...plan,
      chapters: [...plan.chapters, makeChapter("eviction", [{}])],
    };
    const answerText = [
      "[[SECTION:eviction]]Eviction body explaining what happens when full.",
      "[[FOLLOWUPS]]",
      "- When should entries expire?",
      "- How is eviction measured?",
      "- What policy is fair?",
    ].join("\n");
    const { provider, calls } = makeStreamProvider(answerText);
    const outcome = await generateAnswer({
      provider,
      sessionId: "ses_follow_plan",
      mode: "followup",
      topic: "How caches work",
      material: null,
      scene: null,
      plan: lessonPlanAnswerSections(extended),
      lessonPlan: extended,
      question: "What happens when the cache is full?",
      previousTurns: [INITIAL_TURN],
    });

    expect(outcome.ok).toBe(true);
    if (outcome.ok) expect(outcome.sections.map((section) => section.id)).toEqual(["eviction"]);
    const prompt = calls[0].messages[0].content;
    expect(prompt).toContain("Chapter eviction");
    expect(prompt).toContain("What happens when the cache is full?");
    expect(prompt).toContain("Answer this follow-up question directly");
  });
});
