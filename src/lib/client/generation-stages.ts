import type { LessonProgressStage } from "@/lib/lessons/events";

export type GenerationStageStatus = "pending" | "current" | "done" | "error";

export type GenerationStage = {
  id: string;
  label: string;
  note?: string;
  status: GenerationStageStatus;
};

export type GenerationProgress = {
  stage: LessonProgressStage;
  message: string;
  attempt?: number;
};

const STAGE_DEFINITIONS: Array<{ id: LessonProgressStage; label: string }> = [
  { id: "planning", label: "Planning chapters and checkpoints" },
  { id: "building", label: "Drawing the scene while writing chapters" },
  { id: "checking", label: "Checking the scene" },
  { id: "laying-out", label: "Setting the stage" },
];

export function createGenerationStages(): GenerationStage[] {
  return STAGE_DEFINITIONS.map((stage, index) => ({
    ...stage,
    status: index === 0 ? "current" : "pending",
  }));
}

/**
 * Applies a real server progress event: earlier stages become done, the
 * active stage is highlighted with the server's note, and later stages reset
 * to pending (so a repair retry visibly goes back to "Building the scene").
 */
export function applyGenerationProgress(
  stages: GenerationStage[],
  progress: GenerationProgress,
): GenerationStage[] {
  const activeIndex = stages.findIndex((stage) => stage.id === progress.stage);
  if (activeIndex === -1) return stages;

  return stages.map((stage, index) => {
    if (index < activeIndex) {
      return { ...stage, status: "done" as const };
    }
    if (index === activeIndex) {
      const note =
        progress.message === stage.label
          ? progress.stage === "building" && progress.attempt && progress.attempt > 1
            ? `Attempt ${progress.attempt}`
            : undefined
          : progress.message;
      return { ...stage, status: "current" as const, note };
    }
    return { ...stage, status: "pending" as const, note: undefined };
  });
}
