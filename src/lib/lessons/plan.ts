import { z } from "zod";
import type { AnswerPlanSection } from "@/lib/lessons/events";
import type { LessonTurn } from "@/lib/lessons/types";
import {
  TEMPLATES,
  stepHasFailure,
  type Scene,
  type Template,
} from "@/lib/scene/schema";

export const PLAN_VISUAL_TYPES = [
  "kv",
  "headers",
  "tokens",
  "vectors",
  "heatmap",
  "probabilities",
  "line",
  "comparison",
] as const;

export type PlanVisualType = (typeof PLAN_VISUAL_TYPES)[number];

const idSchema = z
  .string()
  .trim()
  .regex(
    /^[a-z][a-z0-9-]{0,31}$/,
    "Use lowercase letters, numbers and hyphens, starting with a letter (max 32 characters).",
  );

const chapterIdSchema = z
  .string()
  .trim()
  .max(48, "Chapter ids can be at most 48 characters.")
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use a lowercase slug such as request-path.");

export const plannedStepSchema = z
  .object({
    id: idSchema,
    title: z.string().trim().min(2, "Step title is too short.").max(64, "Step titles can be at most 64 characters."),
    concept: z
      .string()
      .trim()
      .min(10, "Describe the step concept in at least 10 characters.")
      .max(260, "Keep step concepts under 260 characters."),
    craft: z
      .object({
        visual: z.enum(PLAN_VISUAL_TYPES).nullable(),
        code: z.boolean(),
      })
      .strict(),
    isFailure: z.boolean(),
  })
  .strict();

export const lessonCheckpointSchema = z
  .object({
    question: z
      .string()
      .trim()
      .min(8, "Checkpoint questions need at least 8 characters.")
      .max(220, "Keep checkpoint questions under 220 characters."),
    answer: z
      .string()
      .trim()
      .min(10, "Checkpoint answers need at least 10 characters.")
      .max(420, "Keep checkpoint answers under 420 characters."),
  })
  .strict();

export const lessonChapterSchema = z
  .object({
    id: chapterIdSchema,
    heading: z.string().trim().min(2, "Chapter heading is too short.").max(80, "Keep chapter headings under 80 characters."),
    takeaway: z.string().trim().min(10, "Chapter takeaways need at least 10 characters.").max(220, "Keep takeaways under 220 characters."),
    stepIds: z.array(idSchema).min(1).max(14),
    steps: z.array(plannedStepSchema).min(1).max(14),
    checkpoint: lessonCheckpointSchema.nullable(),
  })
  .strict();

export const lessonPlanSchema = z
  .object({
    version: z.literal(1),
    template: z.enum(TEMPLATES),
    estimatedMinutes: z.number().int().min(1).max(30),
    chapters: z.array(lessonChapterSchema).min(1).max(8),
  })
  .strict();

export type PlannedStep = z.infer<typeof plannedStepSchema>;
export type LessonCheckpoint = z.infer<typeof lessonCheckpointSchema>;
export type LessonChapter = z.infer<typeof lessonChapterSchema>;
export type LessonPlan = z.infer<typeof lessonPlanSchema>;

export type PlanMode = "initial" | "extension";

export type PlanValidationOptions = {
  mode?: PlanMode;
  templateOverride?: Template;
  /** Defaults to true for initial plans; authored examples without failure steps can opt out. */
  requireFailure?: boolean;
};

export type PlanValidationResult =
  | { ok: true; plan: LessonPlan }
  | { ok: false; errors: string[] };

function zodIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.join(".");
    return path ? `${path}: ${issue.message}` : issue.message;
  });
}

function flattenPlanSteps(plan: LessonPlan): Array<{ chapter: LessonChapter; step: PlannedStep }> {
  return plan.chapters.flatMap((chapter) =>
    chapter.steps.map((step) => ({ chapter, step })),
  );
}

/**
 * Validates structural rules (Zod) and semantic rules for an initial lesson
 * plan or a plan extended by follow-ups.
 */
export function validateLessonPlan(
  value: unknown,
  options: PlanValidationOptions = {},
): PlanValidationResult {
  const parsed = lessonPlanSchema.safeParse(value);
  if (!parsed.success) return { ok: false, errors: zodIssues(parsed.error) };
  const plan = parsed.data;
  const mode = options.mode ?? "initial";
  const errors: string[] = [];

  if (options.templateOverride && plan.template !== options.templateOverride) {
    errors.push(
      `Lesson plan template "${plan.template}" must match the requested template "${options.templateOverride}".`,
    );
  }

  const chapterIds = new Set<string>();
  for (const chapter of plan.chapters) {
    if (chapterIds.has(chapter.id)) errors.push(`Duplicate chapter id "${chapter.id}".`);
    chapterIds.add(chapter.id);

    const plannedIds = chapter.steps.map((step) => step.id);
    if (
      plannedIds.length !== chapter.stepIds.length ||
      plannedIds.some((id, index) => id !== chapter.stepIds[index])
    ) {
      errors.push(
        `Chapter "${chapter.id}" stepIds must match its steps in order (${plannedIds.join(", ")}).`,
      );
    }
  }

  const stepIds = new Set<string>();
  for (const { step } of flattenPlanSteps(plan)) {
    if (stepIds.has(step.id)) errors.push(`Duplicate step id "${step.id}".`);
    stepIds.add(step.id);
  }

  const totalSteps = stepIds.size;

  if (mode === "initial") {
    if (plan.chapters.length < 3 || plan.chapters.length > 6) {
      errors.push("A lesson plan needs 3 to 6 chapters.");
    }
    if (totalSteps < 6 || totalSteps > 12) {
      errors.push("A lesson plan needs 6 to 12 steps in total.");
    }
    for (const chapter of plan.chapters) {
      if (chapter.steps.length > 5) {
        errors.push(`Chapter "${chapter.id}" has too many steps (at most 5 per chapter).`);
      }
      if (!chapter.checkpoint) {
        errors.push(`Chapter "${chapter.id}" needs a checkpoint question and answer.`);
      }
    }
    if (
      options.requireFailure !== false &&
      !plan.chapters.some((chapter) => chapter.steps.some((step) => step.isFailure))
    ) {
      errors.push("Include at least one failure or boundary step (isFailure: true).");
    }
    const craftSteps = plan.chapters
      .flatMap((chapter) => chapter.steps)
      .filter((step) => step.craft.visual !== null || step.craft.code).length;
    if (craftSteps < Math.ceil(totalSteps / 2)) {
      errors.push(
        "Plan a visual or code craft for at least half of the steps (a visual block or a code snippet).",
      );
    }
  } else {
    if (plan.chapters.length > 8) {
      errors.push("A lesson plan can have at most 8 chapters after follow-ups.");
    }
    if (totalSteps > 14) {
      errors.push("A lesson plan can have at most 14 steps after follow-ups.");
    }
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, plan };
}

export function lessonPlanAnswerSections(plan: LessonPlan): AnswerPlanSection[] {
  return plan.chapters.map((chapter) => ({
    id: chapter.id,
    heading: chapter.heading,
    stepIds: [...chapter.stepIds],
  }));
}

function fitText(raw: string, min: number, max: number, fallback: string): string {
  let text = raw.replace(/\s+/g, " ").trim();
  if (!text) text = fallback;
  if (text.length < min) text = `${text} ${fallback}`.replace(/\s+/g, " ").trim();
  if (text.length > max) text = `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
  if (text.length < min) {
    const base = fallback.slice(0, max);
    text = base.padEnd(min, base.at(-1) ?? ".");
  }
  return text.slice(0, max);
}

function groupStepsBySection(scene: Scene): Array<{ id: string; steps: Scene["steps"] }> {
  const groups = new Map<string, Scene["steps"]>();
  for (const step of scene.steps) {
    const id = step.answerSection ?? step.id;
    const existing = groups.get(id);
    if (existing) existing.push(step);
    else groups.set(id, [step]);
  }
  return Array.from(groups.entries()).map(([id, steps]) => ({ id, steps }));
}

/**
 * Synthesizes a displayable plan for stored lessons created before plans
 * existed. Checkpoints are null; all other fields are derived from the scene
 * and existing turn headings.
 */
export function buildLegacyLessonPlan(input: {
  scene: Scene;
  turns?: LessonTurn[];
}): LessonPlan {
  const { scene, turns = [] } = input;
  const initialTurn = turns.find((turn) => turn.question === null) ?? turns[0];
  const groups = groupStepsBySection(scene);

  const chapters: LessonChapter[] = groups.map((group, chapterIndex) => {
    const first = group.steps[0];
    const section = initialTurn?.sections.find((item) => item.id === group.id);
    const steps: PlannedStep[] = group.steps.map((step, stepIndex) => {
      const title = fitText(step.title, 2, 64, `Step ${stepIndex + 1}`);
      const concept = fitText(
        step.narration,
        10,
        260,
        `${title} — ${step.why}`,
      );
      return {
        id: step.id,
        title,
        concept,
        craft: {
          visual: step.visual?.type ?? null,
          code: Boolean(step.code),
        },
        isFailure: stepHasFailure(step),
      };
    });
    return {
      id: group.id,
      heading: fitText(
        section?.heading ?? first.title,
        2,
        80,
        `Chapter ${chapterIndex + 1}`,
      ),
      takeaway: fitText(
        first.why,
        10,
        220,
        "Connect this chapter's steps to the step that follows.",
      ),
      stepIds: steps.map((step) => step.id),
      steps,
      checkpoint: null,
    };
  });

  return {
    version: 1,
    template: scene.template,
    estimatedMinutes: Math.max(1, Math.min(30, Math.round(scene.steps.length * 0.75) || 1)),
    chapters,
  };
}

export type AppendChapterResult =
  | { ok: true; plan: LessonPlan }
  | { ok: false; errors: string[] };

/** Appends one validated chapter without mutating the original plan. */
export function appendChapterToPlan(plan: LessonPlan, chapter: unknown): AppendChapterResult {
  const parsed = lessonChapterSchema.safeParse(chapter);
  if (!parsed.success) return { ok: false, errors: zodIssues(parsed.error) };
  const nextChapter = parsed.data;
  const errors: string[] = [];

  if (nextChapter.checkpoint === null) {
    errors.push(`New chapter "${nextChapter.id}" needs a checkpoint question and answer.`);
  }
  if (plan.chapters.some((existing) => existing.id === nextChapter.id)) {
    errors.push(`Chapter id "${nextChapter.id}" already exists in the lesson plan.`);
  }
  if (nextChapter.steps.length > 5) {
    errors.push(`New chapter "${nextChapter.id}" can have at most 5 steps.`);
  }

  const existingStepIds = new Set(flattenPlanSteps(plan).map(({ step }) => step.id));
  for (const step of nextChapter.steps) {
    if (existingStepIds.has(step.id)) {
      errors.push(`Step id "${step.id}" already exists in the lesson plan.`);
    }
  }

  const totalSteps = flattenPlanSteps(plan).length + nextChapter.steps.length;
  if (plan.chapters.length + 1 > 8) {
    errors.push("A lesson plan can have at most 8 chapters after follow-ups.");
  }
  if (totalSteps > 14) {
    errors.push("A lesson plan can have at most 14 steps after follow-ups.");
  }

  const nextPlan: LessonPlan = {
    ...plan,
    chapters: [...plan.chapters, nextChapter],
  };
  const validated = validateLessonPlan(nextPlan, { mode: "extension" });
  if (!validated.ok) errors.push(...validated.errors);
  return errors.length > 0 ? { ok: false, errors: Array.from(new Set(errors)) } : { ok: true, plan: nextPlan };
}
