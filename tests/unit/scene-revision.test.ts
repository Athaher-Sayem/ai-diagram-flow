// @vitest-environment node
import { describe, expect, it } from "vitest";
import { LlmProviderError, type LlmProvider, type LlmRequest } from "@/lib/ai/provider";
import { generateValidatedScene, type SceneProgressEvent } from "@/lib/ai/scene-generator";
import { validateScene, validateSceneContinuity } from "@/lib/scene/validate";
import type { Scene } from "@/lib/scene/schema";
import { makeValidScene } from "../fixtures/scenes";

function addRetryStep(base: Scene): Scene {
  const revised = structuredClone(base);
  revised.steps.push({
    id: "s7",
    title: "Retry a failed job",
    narration: "A failed job waits briefly and then moves back to the queue for another try.",
    why: "A short delay gives a temporary problem time to clear before the job is retried.",
    activeNodes: ["worker", "api"],
    packets: [{ edge: "worker-api", label: "retry scheduled", type: "success" }],
    visual: {
      type: "comparison",
      title: "Immediate retry vs. delayed retry",
      columns: ["Immediate retry", "Delayed retry"],
      rows: [
        { label: "During a brief outage", cells: ["Fails again", "Has time to recover"] },
        { label: "Queue pressure", cells: ["Higher", "Lower"] },
      ],
    },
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

describe("scene revision continuity", () => {
  it("allows adding new steps, nodes and edges after existing items", () => {
    const base = makeValidScene();
    const revised = addRetryStep(base);
    revised.nodes.push({ id: "audit", kind: "data", label: "Audit log", role: "Records retries" });
    revised.edges.push({ id: "worker-audit", from: "worker", to: "audit", label: "log" });
    revised.steps[6] = {
      ...revised.steps[6],
      activeNodes: ["worker", "api", "audit"],
      visual: undefined,
    };

    expect(validateScene(revised).success).toBe(true);
    expect(validateSceneContinuity(base, revised)).toEqual([]);
  });

  it("accepts an unchanged scene", () => {
    const base = makeValidScene();
    expect(validateSceneContinuity(base, structuredClone(base))).toEqual([]);
  });

  it("rejects removing, changing or reordering existing steps", () => {
    const base = makeValidScene();

    const removed = addRetryStep(base);
    removed.steps = removed.steps.filter((step) => step.id !== "s6");
    expect(validateSceneContinuity(base, removed).join("\n")).toMatch(
      /must keep existing step "s6"/i,
    );

    const edited = addRetryStep(base);
    edited.steps[0].narration = "A rewritten narration that would disagree with the old answer.";
    expect(validateSceneContinuity(base, edited).join("\n")).toMatch(
      /must not change existing step "s1"/i,
    );

    const reordered = addRetryStep(base);
    const s4 = reordered.steps[3];
    const s5 = reordered.steps[4];
    reordered.steps[3] = s5;
    reordered.steps[4] = s4;
    expect(validateSceneContinuity(base, reordered).join("\n")).toMatch(
      /keep existing step "s[45]" in its original order/i,
    );
  });

  it("rejects changing an existing node or edge", () => {
    const base = makeValidScene();

    const editedNode = addRetryStep(base);
    editedNode.nodes[0] = { ...editedNode.nodes[0], role: "A different role" };
    expect(validateSceneContinuity(base, editedNode).join("\n")).toMatch(
      /must not change existing node "api"/i,
    );

    const editedEdge = addRetryStep(base);
    editedEdge.edges[0] = { ...editedEdge.edges[0], label: "renamed" };
    expect(validateSceneContinuity(base, editedEdge).join("\n")).toMatch(
      /must not change existing edge "api-worker"/i,
    );
  });
});

class ScriptedProvider implements LlmProvider {
  readonly name = "scripted-revision";
  readonly calls: LlmRequest[] = [];

  constructor(private readonly replies: Array<{ text: string } | { error: LlmProviderError }>) {}

  async generateJson(request: LlmRequest): Promise<string> {
    this.calls.push({
      ...request,
      messages: request.messages.map((message) => ({ ...message })),
    });
    const next = this.replies.shift();
    if (!next) throw new Error("Scripted provider ran out of replies");
    if ("error" in next) throw next.error;
    return next.text;
  }

  async *streamText(): AsyncIterable<string> {
    yield "";
  }
}

describe("scene revision pipeline", () => {
  it("sends continuity errors back and accepts a repaired scene that adds a step", async () => {
    const base = makeValidScene();
    const dropped = addRetryStep(base);
    dropped.steps = dropped.steps.filter((step) => step.id !== "s6");
    const validRevision = addRetryStep(base);

    const provider = new ScriptedProvider([
      { text: JSON.stringify(dropped) },
      { text: JSON.stringify(validRevision) },
    ]);
    const progress: SceneProgressEvent[] = [];
    const outcome = await generateValidatedScene({
      provider,
      input: { topic: "How a tiny job queue works" },
      sessionId: "ses_revise",
      mode: "revise",
      baseScene: base,
      question: "How are failed jobs retried?",
      onProgress: (event) => progress.push(event),
      retryDelayMs: 0,
    });

    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.attempts).toBe(2);
      expect(outcome.scene.steps).toHaveLength(7);
      expect(outcome.scene.steps[6].id).toBe("s7");
      expect(outcome.positioned.nodes).toHaveLength(3);
      expect(validateSceneContinuity(base, outcome.scene)).toEqual([]);
    }
    expect(provider.calls).toHaveLength(2);
    expect(provider.calls[0].system).toContain("REVISION MODE");
    expect(provider.calls[0].system).toMatch(/Keep every existing node, edge and step/i);
    expect(provider.calls[0].messages[0].content).toContain("Current validated scene JSON");
    expect(provider.calls[0].messages[0].content).toContain(
      "How are failed jobs retried?",
    );
    expect(provider.calls[1].messages).toHaveLength(3);
    expect(provider.calls[1].messages[2].content).toMatch(
      /must keep existing step "s6" in its original order/i,
    );

    expect(progress.map((event) => event.stage)).toEqual([
      "planning",
      "building",
      "checking",
      "building",
      "checking",
      "laying-out",
    ]);
    expect(progress[0].message).toBe("Planning the update");
    expect(progress[1].message).toBe("Updating the scene");
    expect(progress[4].message).toBe("Updated scene passed validation");
  });

  it("accepts an unchanged scene when no diagram change is needed", async () => {
    const base = makeValidScene();
    const provider = new ScriptedProvider([{ text: JSON.stringify(base) }]);
    const outcome = await generateValidatedScene({
      provider,
      input: { topic: "How a tiny job queue works" },
      sessionId: "ses_revise_same",
      mode: "revise",
      baseScene: base,
      question: "Why does the API reply before the job finishes?",
      retryDelayMs: 0,
    });

    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.attempts).toBe(1);
      expect(outcome.scene).toEqual(base);
    }
    expect(provider.calls).toHaveLength(1);
  });

  it("fails with validation errors after three continuity violations", async () => {
    const base = makeValidScene();
    // Still 6 steps and structurally valid, but the existing "s6" step was removed.
    const droppedStep = addRetryStep(base);
    droppedStep.steps = droppedStep.steps.filter((step) => step.id !== "s6");
    expect(validateScene(droppedStep).success).toBe(true);
    const provider = new ScriptedProvider([
      { text: JSON.stringify(droppedStep) },
      { text: JSON.stringify(droppedStep) },
      { text: JSON.stringify(droppedStep) },
    ]);

    const outcome = await generateValidatedScene({
      provider,
      input: { topic: "How a tiny job queue works" },
      sessionId: "ses_revise_bad",
      mode: "revise",
      baseScene: base,
      question: "Can you add a retry step?",
      retryDelayMs: 0,
    });

    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.reason).toBe("validation");
      expect(outcome.attempts).toBe(3);
      if (outcome.reason === "validation") {
        expect(outcome.errors.join("\n")).toMatch(/must keep existing step "s6"/i);
      }
    }
    expect(provider.calls).toHaveLength(3);
  });
});
