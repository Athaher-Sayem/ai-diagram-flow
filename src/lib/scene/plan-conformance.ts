import type { LessonPlan } from "@/lib/lessons/plan";
import { stepHasFailure, type Scene } from "@/lib/scene/schema";

/**
 * Checks that a generated scene realizes the accepted lesson plan: matching
 * template, exact step ids/titles/order, chapter answer sections, planned
 * visual/code craft and failure markers. Returns readable repair messages.
 */
export function validateSceneAgainstPlan(scene: Scene, plan: LessonPlan): string[] {
  const errors: string[] = [];

  if (scene.template !== plan.template) {
    errors.push(
      `Scene template "${scene.template}" must match the lesson plan template "${plan.template}".`,
    );
  }

  const planned = plan.chapters.flatMap((chapter) =>
    chapter.steps.map((step) => ({ chapter, step })),
  );
  const plannedIds = planned.map(({ step }) => step.id);
  const actualIds = scene.steps.map((step) => step.id);
  const orderMatches =
    plannedIds.length === actualIds.length &&
    plannedIds.every((id, index) => id === actualIds[index]);

  if (!orderMatches) {
    errors.push(
      `Scene step ids and order must match the lesson plan in order: expected ${plannedIds.join(", ")}; got ${actualIds.join(", ")}.`,
    );
  }

  const actualById = new Map(scene.steps.map((step) => [step.id, step]));
  for (const { chapter, step: plannedStep } of planned) {
    const actual = actualById.get(plannedStep.id);
    if (!actual) {
      if (orderMatches) {
        errors.push(`Scene is missing planned step "${plannedStep.id}".`);
      }
      continue;
    }

    if (actual.title.trim() !== plannedStep.title.trim()) {
      errors.push(
        `Step "${plannedStep.id}" title must be "${plannedStep.title}" (got "${actual.title}").`,
      );
    }

    if ((actual.answerSection ?? "") !== chapter.id) {
      errors.push(
        `Step "${plannedStep.id}" must use answerSection "${chapter.id}" (got "${actual.answerSection ?? "none"}").`,
      );
    }

    if (plannedStep.craft.visual !== null && actual.visual?.type !== plannedStep.craft.visual) {
      errors.push(
        `Step "${plannedStep.id}" needs a "${plannedStep.craft.visual}" visual block as planned.`,
      );
    }

    if (plannedStep.craft.code && !actual.code) {
      errors.push(`Step "${plannedStep.id}" needs a code block as planned.`);
    }

    if (plannedStep.isFailure && !stepHasFailure(actual)) {
      errors.push(
        `Step "${plannedStep.id}" is planned as a failure step and needs failedNodes, failedEdges or an error packet.`,
      );
    }
  }

  return errors;
}
