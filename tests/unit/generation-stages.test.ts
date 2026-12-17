import { describe, expect, it } from "vitest";
import {
  applyGenerationProgress,
  createGenerationStages,
} from "@/lib/client/generation-stages";

describe("generation stage progress", () => {
  it("starts with planning current and the rest pending", () => {
    const stages = createGenerationStages();
    expect(stages.map((stage) => [stage.id, stage.status])).toEqual([
      ["planning", "current"],
      ["building", "pending"],
      ["checking", "pending"],
      ["laying-out", "pending"],
    ]);
  });

  it("marks earlier stages done and shows the server note on the active stage", () => {
    let stages = createGenerationStages();
    stages = applyGenerationProgress(stages, {
      stage: "planning",
      message: "Planning chapters and checkpoints",
    });
    expect(stages[0]).toMatchObject({ id: "planning", status: "current" });
    expect(stages[0].note).toBeUndefined();

    stages = applyGenerationProgress(stages, {
      stage: "building",
      message: "Drawing the scene while writing chapters",
      attempt: 1,
    });
    expect(stages.map((stage) => stage.status)).toEqual(["done", "current", "pending", "pending"]);
    expect(stages[1].note).toBeUndefined();

    stages = applyGenerationProgress(stages, {
      stage: "checking",
      message: "Found 2 issues — asking for a fix",
      attempt: 1,
    });
    expect(stages.map((stage) => stage.status)).toEqual(["done", "done", "current", "pending"]);
    expect(stages[2].note).toBe("Found 2 issues — asking for a fix");
  });

  it("goes back to Building on a repair retry and resets later stages", () => {
    let stages = createGenerationStages();
    stages = applyGenerationProgress(stages, { stage: "building", message: "Building the scene", attempt: 1 });
    stages = applyGenerationProgress(stages, {
      stage: "checking",
      message: "Found 1 issue — asking for a fix",
      attempt: 1,
    });
    stages = applyGenerationProgress(stages, {
      stage: "building",
      message: "Rebuilding with the checker's feedback (attempt 2)",
      attempt: 2,
    });

    expect(stages.map((stage) => stage.status)).toEqual(["done", "current", "pending", "pending"]);
    expect(stages[1].note).toContain("Rebuilding");
    expect(stages[2].note).toBeUndefined();
  });

  it("never moves backward to an earlier stage after checking passes", () => {
    let stages = createGenerationStages();
    stages = applyGenerationProgress(stages, { stage: "building", message: "Building the scene", attempt: 2 });
    stages = applyGenerationProgress(stages, { stage: "checking", message: "Scene passed validation", attempt: 2 });
    stages = applyGenerationProgress(stages, { stage: "laying-out", message: "Setting the stage", attempt: 2 });

    expect(stages.map((stage) => stage.status)).toEqual(["done", "done", "done", "current"]);
    expect(stages[2].note).toBe("Scene passed validation");
    expect(stages[3].note).toBeUndefined();
  });

  it("ignores unknown stages", () => {
    const stages = createGenerationStages();
    expect(applyGenerationProgress(stages, { stage: "answering", message: "Writing" })).toBe(stages);
  });
});
