import { z } from "zod";
import {
  appendChapterToPlan,
  lessonChapterSchema,
  lessonCheckpointSchema,
  type LessonPlan,
} from "@/lib/lessons/plan";
import type { Scene } from "@/lib/scene/schema";
import { parseJsonObject, zodIssueMessages } from "./json-output";
import {
  buildFollowUpPlanRetryMessage,
  buildFollowUpPlanUserPrompt,
  FOLLOWUP_PLAN_SYSTEM_PROMPT,
} from "./plan-prompts";
import {
  isTransientProviderError,
  LlmProviderError,
  type LlmMessage,
  type LlmProvider,
} from "./provider";

const followUpChapterSchema = lessonChapterSchema.extend({
  checkpoint: lessonCheckpointSchema,
});

export const followUpDecisionSchema = z.discriminatedUnion("needsSceneChange", [
  z.object({ needsSceneChange: z.literal(false), chapter: z.null() }).strict(),
  z.object({ needsSceneChange: z.literal(true), chapter: followUpChapterSchema }).strict(),
]);

export type FollowUpDecision = z.infer<typeof followUpDecisionSchema>;

export type FollowUpDecisionValidation =
  | { ok: true; decision: FollowUpDecision }
  | { ok: false; errors: string[] };

/** Validates a follow-up planner decision against plan/scene ids and capacity. */
export function validateFollowUpDecision(
  plan: LessonPlan,
  scene: Scene,
  value: unknown,
): FollowUpDecisionValidation {
  const parsed = followUpDecisionSchema.safeParse(value);
  if (!parsed.success) return { ok: false, errors: zodIssueMessages(parsed.error) };
  if (!parsed.data.needsSceneChange) return { ok: true, decision: parsed.data };

  const chapter = parsed.data.chapter;
  const errors: string[] = [];

  if (chapter.steps.length < 1 || chapter.steps.length > 3) {
    errors.push("Add 1 to 3 new steps in the follow-up chapter (at most 3).");
  }

  const chapterStepIds = chapter.steps.map((step) => step.id);
  if (new Set(chapterStepIds).size !== chapterStepIds.length) {
    errors.push("Step ids inside the follow-up chapter must be unique.");
  }

  const sceneStepIds = new Set(scene.steps.map((step) => step.id));
  for (const step of chapter.steps) {
    if (sceneStepIds.has(step.id)) {
      errors.push(
        `Step id "${step.id}" already exists in the scene; use a unique id for the new step.`,
      );
    }
  }

  const allowedNewSteps = Math.max(0, 14 - scene.steps.length);
  if (chapter.steps.length > allowedNewSteps) {
    errors.push(
      `A scene can have at most 14 steps; the current scene has ${scene.steps.length} steps, so add at most ${allowedNewSteps} new step(s).`,
    );
  }

  const appended = appendChapterToPlan(plan, chapter);
  if (!appended.ok) errors.push(...appended.errors);

  return errors.length > 0
    ? { ok: false, errors: Array.from(new Set(errors)) }
    : { ok: true, decision: parsed.data };
}

export type FollowUpPlanProgressEvent = {
  stage: "planning";
  message: string;
  attempt?: number;
};

export type FollowUpPlanOutcome =
  | { ok: true; decision: FollowUpDecision; attempts: number }
  | {
      ok: false;
      reason: "provider";
      message: string;
      code: string;
      attempts: number;
    }
  | { ok: false; reason: "aborted"; message: string; attempts: number };

export type PlanFollowUpOptions = {
  provider: LlmProvider;
  plan: LessonPlan;
  scene: Scene;
  question: string;
  sessionId: string;
  signal?: AbortSignal;
  onProgress?: (event: FollowUpPlanProgressEvent) => void;
  /** Repair attempts after the first try. Default 1 (2 attempts total), then fall back to no scene change. */
  maxRepairs?: number;
  timeoutMs?: number;
  retryDelayMs?: number;
};

const DEFAULT_TIMEOUT_MS = 120_000;
const DEFAULT_RETRY_DELAY_MS = 350;
const MAX_RAW_OUTPUT_IN_REPAIR = 12_000;
const NO_CHANGE: FollowUpDecision = { needsSceneChange: false, chapter: null };

function createRequestSignal(
  callerSignal: AbortSignal | undefined,
  timeoutMs: number,
): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(Math.max(1, timeoutMs));
  if (!callerSignal) return timeoutSignal;
  return AbortSignal.any([callerSignal, timeoutSignal]);
}

function wait(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (ms <= 0) return Promise.resolve(!signal?.aborted);
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve(false);
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve(true);
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      resolve(false);
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Plans a follow-up before answering: decides whether existing scene steps are
 * enough (fast path) or a new chapter with 1–3 steps should be appended.
 * Validation failures repair once and then fall back to no scene change.
 */
export async function planFollowUp(
  options: PlanFollowUpOptions,
): Promise<FollowUpPlanOutcome> {
  const {
    provider,
    plan,
    scene,
    question,
    sessionId,
    signal,
    onProgress,
    maxRepairs = 1,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    retryDelayMs = DEFAULT_RETRY_DELAY_MS,
  } = options;

  if (signal?.aborted) {
    return { ok: false, reason: "aborted", message: "Planning the follow-up was cancelled.", attempts: 0 };
  }

  const totalAttempts = Math.max(1, Math.floor(maxRepairs) + 1);
  const emit = (event: FollowUpPlanProgressEvent) => onProgress?.(event);
  const remainingSteps = Math.max(0, 14 - scene.steps.length);
  const remainingChapters = Math.max(0, 8 - plan.chapters.length);
  const messages: LlmMessage[] = [
    {
      role: "user",
      content: buildFollowUpPlanUserPrompt({
        plan,
        scene,
        question,
        remainingSteps,
        remainingChapters,
      }),
    },
  ];

  emit({
    stage: "planning",
    message: "Checking whether the diagram needs an update",
    attempt: 1,
  });

  let attempt = 0;
  while (attempt < totalAttempts) {
    attempt += 1;

    let raw: string;
    const requestSignal = createRequestSignal(signal, timeoutMs);
    try {
      raw = await provider.generateJson({
        system: FOLLOWUP_PLAN_SYSTEM_PROMPT,
        messages: messages.map((message) => ({ ...message })),
        sessionId,
        signal: requestSignal,
      });
    } catch (error) {
      const mapped =
        error instanceof LlmProviderError
          ? error
          : new LlmProviderError(
              "upstream",
              "The AI provider failed while planning the follow-up. Please try again.",
            );

      if (mapped.code === "aborted" || signal?.aborted) {
        return { ok: false, reason: "aborted", message: "Planning the follow-up was cancelled.", attempts: attempt };
      }

      if (isTransientProviderError(mapped) && attempt < totalAttempts) {
        const continued = await wait(retryDelayMs * attempt, signal);
        if (!continued) {
          return { ok: false, reason: "aborted", message: "Planning the follow-up was cancelled.", attempts: attempt };
        }
        continue;
      }

      return {
        ok: false,
        reason: "provider",
        message: mapped.message,
        code: mapped.code,
        attempts: attempt,
      };
    }

    const parsed = parseJsonObject(raw);
    let errors: string[] = [];
    if (!parsed.ok) {
      errors = [parsed.error];
    } else {
      const validation = validateFollowUpDecision(plan, scene, parsed.value);
      if (validation.ok) {
        return { ok: true, decision: validation.decision, attempts: attempt };
      }
      errors = validation.errors;
    }

    if (attempt < totalAttempts) {
      messages.push({ role: "assistant", content: raw.slice(0, MAX_RAW_OUTPUT_IN_REPAIR) });
      messages.push({ role: "user", content: buildFollowUpPlanRetryMessage(errors) });
      continue;
    }

    // Still invalid after repairs: answer from the existing scene instead of blocking.
    return { ok: true, decision: NO_CHANGE, attempts: attempt };
  }

  return { ok: true, decision: NO_CHANGE, attempts: attempt };
}
