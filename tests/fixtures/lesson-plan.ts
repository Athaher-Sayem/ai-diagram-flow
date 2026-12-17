import type { LessonChapter, LessonPlan } from "@/lib/lessons/plan";
import { stepHasFailure, type Scene } from "@/lib/scene/schema";

export function makePlannedStep(
  id: string,
  overrides: Partial<LessonChapter["steps"][number]> = {},
): LessonChapter["steps"][number] {
  return {
    id,
    title: `Explain ${id}`,
    concept: `Concrete explanation of ${id} with an example.`,
    craft: { visual: null, code: false },
    isFailure: false,
    ...overrides,
  };
}

export function makeChapter(
  id: string,
  stepOverrides: Array<Partial<LessonChapter["steps"][number]>> = [],
  overrides: Partial<LessonChapter> = {},
): LessonChapter {
  const count = Math.max(1, stepOverrides.length || 2);
  const steps = Array.from({ length: count }, (_, index) =>
    makePlannedStep(`${id}-s${index + 1}`, stepOverrides[index] ?? {}),
  );
  return {
    id,
    heading: `Chapter ${id}`,
    takeaway: `Key takeaway for chapter ${id}.`,
    stepIds: steps.map((step) => step.id),
    steps,
    checkpoint: {
      question: `What happens in chapter ${id}?`,
      answer: `A concise recall answer for chapter ${id}.`,
    },
    ...overrides,
  };
}

export function makeValidPlan(overrides: Partial<LessonPlan> = {}): LessonPlan {
  return {
    version: 1,
    template: "architecture",
    estimatedMinutes: 4,
    chapters: [
      makeChapter("overview", [
        { craft: { visual: "kv", code: false } },
        { craft: { visual: null, code: false } },
      ]),
      makeChapter("flow", [
        { craft: { visual: null, code: true } },
        { craft: { visual: "headers", code: false } },
      ]),
      makeChapter("failure", [
        { craft: { visual: null, code: false } },
        { craft: { visual: "comparison", code: false }, isFailure: true },
      ]),
    ],
    ...overrides,
  };
}

/** Builds an initial-valid plan whose chapters match a scene's answerSection groups. */
export function makePlanForScene(scene: Scene): LessonPlan {
  const groups = new Map<string, Scene["steps"]>();
  for (const step of scene.steps) {
    const id = step.answerSection ?? step.id;
    const list = groups.get(id);
    if (list) list.push(step);
    else groups.set(id, [step]);
  }
  const chapters: LessonChapter[] = Array.from(groups.entries()).map(([id, steps]) => {
    const heading = steps[0].title.slice(0, 80);
    const takeaway = steps[0].why.length >= 10 ? steps[0].why.slice(0, 220) : `${steps[0].why} (key idea)`;
    return {
      id,
      heading,
      takeaway,
      stepIds: steps.map((step) => step.id),
      steps: steps.map((step) => ({
        id: step.id,
        title: step.title.trim(),
        concept:
          step.narration.trim().length >= 10
            ? step.narration.trim().slice(0, 260)
            : `${step.narration.trim()} — ${step.title}`.slice(0, 260),
        craft: { visual: step.visual?.type ?? null, code: Boolean(step.code) },
        isFailure: stepHasFailure(step),
      })),
      checkpoint: {
        question: `What happens in "${heading}"?`,
        answer: `${steps[0].why} The key point is that ${steps[0].narration}`.slice(0, 420),
      },
    };
  });
  return {
    version: 1,
    template: scene.template,
    estimatedMinutes: Math.max(1, Math.min(30, Math.round(scene.steps.length * 0.75))),
    chapters,
  };
}
