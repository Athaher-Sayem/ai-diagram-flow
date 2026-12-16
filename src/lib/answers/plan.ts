import type { AnswerPlanSection } from "@/lib/lessons/events";
import type { Scene } from "@/lib/scene/schema";

/**
 * Builds the section plan for a written answer from the scene's steps.
 * Steps that share an answerSection slug form one section, headed by the first
 * step's title. Steps without a slug get their own section so every step is
 * still reachable from the answer.
 */
export function buildAnswerPlan(scene: Scene): AnswerPlanSection[] {
  const groups = new Map<string, AnswerPlanSection>();

  for (const step of scene.steps) {
    const id = step.answerSection ?? step.id;
    let group = groups.get(id);
    if (!group) {
      group = { id, heading: step.title, stepIds: [] };
      groups.set(id, group);
    }
    group.stepIds.push(step.id);
  }

  return [...groups.values()];
}

/**
 * Maps a section back to the first step it covers in the current scene.
 * Returns null for sections that are not linked to a step (for example the
 * fallback answer when the diagram failed).
 */
export function stepIndexForSection(
  section: Pick<AnswerPlanSection, "id" | "stepIds">,
  scene: Scene,
): number | null {
  for (const stepId of section.stepIds) {
    const index = scene.steps.findIndex((step) => step.id === stepId);
    if (index !== -1) return index;
  }
  const bySlug = scene.steps.findIndex((step) => step.answerSection === section.id);
  return bySlug === -1 ? null : bySlug;
}

/** Finds the first planned section containing a given step id. */
export function sectionIdForStep(
  stepId: string,
  plan: AnswerPlanSection[],
): string | null {
  const section = plan.find((item) => item.stepIds.includes(stepId));
  return section?.id ?? null;
}
