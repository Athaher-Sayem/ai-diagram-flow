// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { generateLessonPlan } from "@/lib/ai/plan-generator";
import {
  planFollowUp,
  validateFollowUpDecision,
} from "@/lib/ai/followup-planner";
import {
  LlmProviderError,
  type LlmProvider,
  type LlmRequest,
} from "@/lib/ai/provider";
import type { LessonChapter } from "@/lib/lessons/plan";
import { makeChapter, makeValidPlan } from "../fixtures/lesson-plan";
import { makeValidScene } from "../fixtures/scenes";

type Reply = { content?: string; error?: unknown };

function makeProvider(replies: Reply[]) {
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

const input = { topic: "How caches work", material: "Course notes about caches." };

describe("generateLessonPlan", () => {
  it("sends the topic, material and template choice, then returns a validated plan", async () => {
    const plan = makeValidPlan();
    const { provider, calls } = makeProvider([{ content: JSON.stringify(plan) }]);

    const outcome = await generateLessonPlan({
      provider,
      input,
      sessionId: "ses_plan",
      retryDelayMs: 0,
    });

    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.attempts).toBe(1);
      expect(outcome.plan).toEqual(plan);
    }
    expect(calls).toHaveLength(1);
    expect(calls[0].sessionId).toBe("ses_plan");
    expect(calls[0].system.toLowerCase()).toContain("lesson plan");
    expect(calls[0].messages[0].content).toContain("How caches work");
    expect(calls[0].messages[0].content).toContain("Course notes about caches.");
    expect(calls[0].messages[0].content).toMatch(/choose.*template|template/i);

    const { provider: treeProvider, calls: treeCalls } = makeProvider([
      { content: JSON.stringify({ ...makeValidPlan(), template: "tree" }) },
    ]);
    const treeOutcome = await generateLessonPlan({
      provider: treeProvider,
      input,
      sessionId: "ses_tree",
      templateOverride: "tree",
      retryDelayMs: 0,
    });
    expect(treeOutcome.ok).toBe(true);
    expect(treeCalls[0].messages[0].content).toContain('"tree"');
  });

  it("repairs an invalid plan and includes the validation feedback", async () => {
    const invalid = makeValidPlan({
      chapters: makeValidPlan().chapters.map((chapter) => ({
        ...chapter,
        steps: chapter.steps.map((step) => ({ ...step, isFailure: false })),
      })),
    });
    const valid = makeValidPlan();
    const { provider, calls } = makeProvider([
      { content: JSON.stringify(invalid) },
      { content: JSON.stringify(valid) },
    ]);

    const outcome = await generateLessonPlan({
      provider,
      input,
      sessionId: "ses_repair",
      retryDelayMs: 0,
    });

    expect(outcome.ok).toBe(true);
    if (outcome.ok) expect(outcome.attempts).toBe(2);
    expect(calls).toHaveLength(2);
    expect(calls[1].messages.length).toBeGreaterThan(1);
    const lastMessage = calls[1].messages[calls[1].messages.length - 1];
    expect(lastMessage.role).toBe("user");
    expect(lastMessage.content).toMatch(/failure/i);
  });

  it("requires explicit template overrides to match", async () => {
    const { provider, calls } = makeProvider([
      { content: JSON.stringify(makeValidPlan({ template: "architecture" })) },
      { content: JSON.stringify(makeValidPlan({ template: "tree" })) },
    ]);
    const outcome = await generateLessonPlan({
      provider,
      input,
      sessionId: "ses_template",
      templateOverride: "tree",
      retryDelayMs: 0,
    });
    expect(outcome.ok).toBe(true);
    if (outcome.ok) expect(outcome.plan.template).toBe("tree");
    const retryMessage = calls[1].messages[calls[1].messages.length - 1].content;
    expect(retryMessage).toMatch(/template.*tree|tree.*template/i);
  });

  it("fails with a validation outcome after exhausting repair attempts", async () => {
    const broken = { version: 1, template: "architecture" };
    const { provider } = makeProvider([
      { content: JSON.stringify(broken) },
      { content: JSON.stringify(broken) },
      { content: JSON.stringify(broken) },
    ]);
    const outcome = await generateLessonPlan({
      provider,
      input,
      sessionId: "ses_bad",
      retryDelayMs: 0,
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.reason).toBe("validation");
      expect(outcome.attempts).toBe(3);
      if (outcome.reason === "validation") expect(outcome.errors.length).toBeGreaterThan(0);
    }
  });

  it("handles provider failures and aborts", async () => {
    const auth = makeProvider([{ error: new LlmProviderError("auth", "Bad key") }]);
    const authOutcome = await generateLessonPlan({
      provider: auth.provider,
      input,
      sessionId: "ses_auth",
      retryDelayMs: 0,
    });
    expect(authOutcome).toMatchObject({ ok: false, reason: "provider", code: "auth", attempts: 1 });

    const transient = makeProvider([
      { error: new LlmProviderError("timeout", "Slow") },
      { content: JSON.stringify(makeValidPlan()) },
    ]);
    const transientOutcome = await generateLessonPlan({
      provider: transient.provider,
      input,
      sessionId: "ses_retry",
      retryDelayMs: 0,
    });
    expect(transientOutcome.ok).toBe(true);
    if (transientOutcome.ok) expect(transientOutcome.attempts).toBe(2);

    const controller = new AbortController();
    controller.abort();
    const aborted = makeProvider([]);
    const abortedOutcome = await generateLessonPlan({
      provider: aborted.provider,
      input,
      sessionId: "ses_abort",
      signal: controller.signal,
    });
    expect(abortedOutcome).toMatchObject({ ok: false, reason: "aborted", attempts: 0 });
    expect(aborted.calls).toHaveLength(0);
  });
});

describe("follow-up planner", () => {
  const scene = makeValidScene();
  const plan = makeValidPlan();
  const question = "What happens when the cache is full?";
  const validChapter = makeChapter("eviction", [
    { craft: { visual: "kv", code: false } },
    { craft: { visual: null, code: false } },
  ]);

  it("accepts a no-scene-change decision and sends plan, scene, question and capacity", async () => {
    const { provider, calls } = makeProvider([
      { content: JSON.stringify({ needsSceneChange: false, chapter: null }) },
    ]);
    const outcome = await planFollowUp({
      provider,
      plan,
      scene,
      question,
      sessionId: "ses_follow",
      retryDelayMs: 0,
    });
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.decision).toEqual({ needsSceneChange: false, chapter: null });
      expect(outcome.attempts).toBe(1);
    }
    expect(calls).toHaveLength(1);
    const prompt = calls[0].messages[0].content;
    expect(prompt).toContain("What happens when the cache is full?");
    expect(prompt).toContain("Chapter overview");
    expect(prompt).toContain(scene.steps[0].id);
    expect(prompt).toMatch(/at most 3|1 to 3|capacity/i);
  });

  it("accepts a valid scene-change chapter", async () => {
    const { provider } = makeProvider([
      { content: JSON.stringify({ needsSceneChange: true, chapter: validChapter }) },
    ]);
    const outcome = await planFollowUp({
      provider,
      plan,
      scene,
      question,
      sessionId: "ses_follow",
      retryDelayMs: 0,
    });
    expect(outcome.ok).toBe(true);
    if (outcome.ok && outcome.decision.needsSceneChange) {
      expect(outcome.decision.chapter).toEqual(validChapter);
    }
  });

  it("repairs an invalid chapter and falls back to no scene change after repeated failures", async () => {
    const colliding = { ...validChapter, id: "overview" };
    const { provider, calls } = makeProvider([
      { content: JSON.stringify({ needsSceneChange: true, chapter: colliding }) },
      { content: JSON.stringify({ needsSceneChange: true, chapter: validChapter }) },
    ]);
    const repaired = await planFollowUp({
      provider,
      plan,
      scene,
      question,
      sessionId: "ses_repair",
      retryDelayMs: 0,
    });
    expect(repaired.ok).toBe(true);
    if (repaired.ok) expect(repaired.attempts).toBe(2);
    expect(calls[1].messages[calls[1].messages.length - 1].content).toMatch(/already exists/i);

    const broken = { needsSceneChange: true, chapter: { ...validChapter, checkpoint: null } };
    const fallbackProvider = makeProvider([
      { content: JSON.stringify(broken) },
      { content: JSON.stringify(broken) },
    ]);
    const fallback = await planFollowUp({
      provider: fallbackProvider.provider,
      plan,
      scene,
      question,
      sessionId: "ses_fallback",
      retryDelayMs: 0,
    });
    expect(fallback).toMatchObject({
      ok: true,
      decision: { needsSceneChange: false, chapter: null },
      attempts: 2,
    });
  });

  it("rejects chapters that exceed capacity or collide with scene steps", () => {
    const errors = (value: unknown) => {
      const result = validateFollowUpDecision(plan, scene, value);
      return result.ok ? [] : result.errors;
    };

    expect(validateFollowUpDecision(plan, scene, { needsSceneChange: false, chapter: null }).ok).toBe(
      true,
    );
    expect(errors({ needsSceneChange: true, chapter: null }).join(" ")).toMatch(/chapter/i);
    expect(errors({ needsSceneChange: false, chapter: validChapter }).join(" ")).toMatch(/null/i);

    const noCheckpoint = { ...validChapter, checkpoint: null };
    expect(errors({ needsSceneChange: true, chapter: noCheckpoint }).join(" ")).toMatch(/checkpoint/i);

    const fourSteps = makeChapter("big", [{}, {}, {}, {}]);
    expect(errors({ needsSceneChange: true, chapter: fourSteps }).join(" ")).toMatch(/1 to 3|at most 3/i);

    const sceneCollision: LessonChapter = {
      ...makeChapter("fresh", [{ id: "s1" }]),
    };
    expect(errors({ needsSceneChange: true, chapter: sceneCollision }).join(" ")).toMatch(/s1/);

    const fullScene = structuredClone(scene);
    for (let index = 0; index < 8; index += 1) {
      fullScene.steps.push({
        ...fullScene.steps[index % fullScene.steps.length],
        id: `extra-${index}`,
        answerSection: undefined,
      });
    }
    expect(fullScene.steps).toHaveLength(14);
    const fullResult = validateFollowUpDecision(plan, fullScene, {
      needsSceneChange: true,
      chapter: validChapter,
    });
    expect(fullResult.ok).toBe(false);
    if (!fullResult.ok) expect(fullResult.errors.join(" ")).toMatch(/14|at most 0/i);
  });

  it("tells the planner when there is no room for new steps and maps provider errors", async () => {
    const fullScene = structuredClone(scene);
    for (let index = 0; index < 8; index += 1) {
      fullScene.steps.push({
        ...fullScene.steps[index % fullScene.steps.length],
        id: `extra-${index}`,
        answerSection: undefined,
      });
    }
    const noRoom = makeProvider([
      { content: JSON.stringify({ needsSceneChange: false, chapter: null }) },
    ]);
    const outcome = await planFollowUp({
      provider: noRoom.provider,
      plan,
      scene: fullScene,
      question,
      sessionId: "ses_full",
      retryDelayMs: 0,
    });
    expect(outcome.ok).toBe(true);
    expect(noRoom.calls[0].messages[0].content).toMatch(/no room|must be false|0 new steps/i);

    const failing = makeProvider([{ error: new LlmProviderError("auth", "Bad key") }]);
    const failure = await planFollowUp({
      provider: failing.provider,
      plan,
      scene,
      question,
      sessionId: "ses_fail",
      retryDelayMs: 0,
    });
    expect(failure).toMatchObject({ ok: false, reason: "provider", code: "auth" });
  });
});
