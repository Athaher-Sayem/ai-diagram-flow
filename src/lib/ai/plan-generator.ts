import { validateLessonPlan, type LessonPlan } from "@/lib/lessons/plan";
import type { Template } from "@/lib/scene/schema";
import { parseJsonObject } from "./json-output";
import {
  buildPlanRetryMessage,
  buildPlanUserPrompt,
  PLAN_SYSTEM_PROMPT,
} from "./plan-prompts";
import type { LessonInput } from "./prompts";
import {
  isTransientProviderError,
  LlmProviderError,
  type LlmMessage,
  type LlmProvider,
} from "./provider";

export type PlanProgressEvent = {
  stage: "planning";
  message: string;
  attempt?: number;
};

export type PlanGenerationOutcome =
  | { ok: true; plan: LessonPlan; attempts: number }
  | {
      ok: false;
      reason: "validation";
      message: string;
      errors: string[];
      attempts: number;
    }
  | {
      ok: false;
      reason: "provider";
      message: string;
      code: string;
      attempts: number;
    }
  | { ok: false; reason: "aborted"; message: string; attempts: number };

export type GeneratePlanOptions = {
  provider: LlmProvider;
  input: LessonInput;
  sessionId: string;
  signal?: AbortSignal;
  templateOverride?: Template;
  onProgress?: (event: PlanProgressEvent) => void;
  /** Repair attempts after the first try. Default 2 (3 attempts total). */
  maxRetries?: number;
  timeoutMs?: number;
  retryDelayMs?: number;
};

const DEFAULT_TIMEOUT_MS = 120_000;
const DEFAULT_RETRY_DELAY_MS = 350;
const MAX_RAW_OUTPUT_IN_REPAIR = 12_000;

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
 * Outline-first pipeline step: asks the model for a validated lesson plan
 * (chapters, checkpoints, step skeleton, template) and repairs validation
 * errors up to maxRetries times. Provider errors retry only when transient.
 */
export async function generateLessonPlan(
  options: GeneratePlanOptions,
): Promise<PlanGenerationOutcome> {
  const {
    provider,
    input,
    sessionId,
    signal,
    templateOverride,
    onProgress,
    maxRetries = 2,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    retryDelayMs = DEFAULT_RETRY_DELAY_MS,
  } = options;

  if (signal?.aborted) {
    return { ok: false, reason: "aborted", message: "Planning the lesson was cancelled.", attempts: 0 };
  }

  const totalAttempts = Math.max(1, Math.floor(maxRetries) + 1);
  const emit = (event: PlanProgressEvent) => onProgress?.(event);
  const messages: LlmMessage[] = [
    { role: "user", content: buildPlanUserPrompt(input, templateOverride) },
  ];

  emit({
    stage: "planning",
    message: templateOverride
      ? `Planning a ${templateOverride} lesson`
      : "Planning chapters and key ideas",
    attempt: 1,
  });

  let attempt = 0;
  while (attempt < totalAttempts) {
    attempt += 1;
    if (attempt > 1) {
      emit({
        stage: "planning",
        message: `Fixing the lesson plan (attempt ${attempt})`,
        attempt,
      });
    }

    let raw: string;
    const requestSignal = createRequestSignal(signal, timeoutMs);
    try {
      raw = await provider.generateJson({
        system: PLAN_SYSTEM_PROMPT,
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
              "The AI provider failed while planning the lesson. Please try again.",
            );

      if (mapped.code === "aborted" || signal?.aborted) {
        return { ok: false, reason: "aborted", message: "Planning the lesson was cancelled.", attempts: attempt };
      }

      if (isTransientProviderError(mapped) && attempt < totalAttempts) {
        const continued = await wait(retryDelayMs * attempt, signal);
        if (!continued) {
          return { ok: false, reason: "aborted", message: "Planning the lesson was cancelled.", attempts: attempt };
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
      const validation = validateLessonPlan(parsed.value, {
        mode: "initial",
        templateOverride,
      });
      if (validation.ok) {
        return { ok: true, plan: validation.plan, attempts: attempt };
      }
      errors = validation.errors;
    }

    if (attempt < totalAttempts) {
      messages.push({ role: "assistant", content: raw.slice(0, MAX_RAW_OUTPUT_IN_REPAIR) });
      messages.push({ role: "user", content: buildPlanRetryMessage(errors) });
      continue;
    }

    return {
      ok: false,
      reason: "validation",
      message: `The lesson plan did not pass validation after ${attempt} attempts.`,
      errors,
      attempts: attempt,
    };
  }

  return {
    ok: false,
    reason: "provider",
    message: "The AI provider did not return a usable lesson plan.",
    code: "upstream",
    attempts: attempt,
  };
}
