import { describe, expect, it } from "vitest";
import {
  buildAnswerPlan,
  sectionIdForStep,
  stepIndexForSection,
} from "@/lib/answers/plan";
import { aiModelScene } from "@/lib/scene/storyboards/ai-model";
import { redisScene } from "@/lib/scene/storyboards/redis";
import { websocketScene } from "@/lib/scene/storyboards/websocket";
import { makeValidScene } from "../fixtures/scenes";

describe("answer section plan", () => {
  it("groups steps that share an answerSection slug, in first-appearance order", () => {
    const scene = makeValidScene();
    const plan = buildAnswerPlan(scene);
    expect(plan.map((section) => section.id)).toEqual(["accept", "work", "failure", "wrap-up"]);
    expect(plan[0]).toEqual({
      id: "accept",
      heading: "Accept the job",
      stepIds: ["s1"],
    });
    expect(plan[3]).toEqual({
      id: "wrap-up",
      heading: "Tell the client",
      stepIds: ["s4", "s5", "s6"],
    });
  });

  it("falls back to a step's own id when answerSection is missing", () => {
    const scene = makeValidScene();
    delete scene.steps[1].answerSection;
    const plan = buildAnswerPlan(scene);
    expect(plan.map((section) => section.id)).toEqual([
      "accept",
      "s2",
      "failure",
      "wrap-up",
    ]);
    expect(plan[1]).toEqual({ id: "s2", heading: "Worker loads the row", stepIds: ["s2"] });
  });

  it("maps sections back to their first step in the scene", () => {
    const scene = makeValidScene();
    const plan = buildAnswerPlan(scene);
    const wrapUp = plan.find((section) => section.id === "wrap-up")!;
    expect(stepIndexForSection(wrapUp, scene)).toBe(3);
    expect(stepIndexForSection({ id: "unlinked", stepIds: [] }, scene)).toBeNull();
    expect(stepIndexForSection({ id: "failure", stepIds: ["s3"] }, scene)).toBe(2);
  });

  it("finds the section that contains a step", () => {
    const plan = buildAnswerPlan(makeValidScene());
    expect(sectionIdForStep("s5", plan)).toBe("wrap-up");
    expect(sectionIdForStep("s2", plan)).toBe("work");
    expect(sectionIdForStep("missing", plan)).toBeNull();
  });

  it("produces grouped plans for all three hand-built examples", () => {
    expect(buildAnswerPlan(redisScene).map((section) => section.id)).toEqual([
      "connection",
      "middleware",
      "request",
      "save-and-respond",
      "cache-hit",
      "failure-fallback",
    ]);
    expect(buildAnswerPlan(websocketScene).map((section) => section.id)).toEqual([
      "handshake",
      "open-connection",
      "frames",
      "keep-alive",
      "disconnect",
    ]);
    expect(buildAnswerPlan(aiModelScene).map((section) => section.id)).toEqual([
      "tokens",
      "embeddings",
      "attention",
      "next-token",
      "generation-loop",
      "training",
    ]);
    for (const scene of [redisScene, websocketScene, aiModelScene]) {
      const plan = buildAnswerPlan(scene);
      expect(plan.length).toBeGreaterThanOrEqual(3);
      expect(plan.length).toBeLessThanOrEqual(6);
      const covered = new Set(plan.flatMap((section) => section.stepIds));
      expect(covered.size).toBe(scene.steps.length);
    }
  });
});
