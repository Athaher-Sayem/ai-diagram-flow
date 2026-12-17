import type { LessonChapter, LessonPlan } from "@/lib/lessons/plan";
import { layoutScene, type PositionedScene } from "@/lib/scene/layout";
import { assessSceneCraft } from "@/lib/scene/craft";
import { validateSceneAgainstPlan } from "@/lib/scene/plan-conformance";
import type { Scene } from "@/lib/scene/schema";
import {
  parseSceneJson,
  validateScene,
  validateSceneContinuity,
} from "@/lib/scene/validate";
import {
  buildSceneCraftReviewMessage,
  buildSceneFromPlanUserPrompt,
  buildSceneRetryMessage,
  buildSceneRevisionUserPrompt,
  buildSceneUserPrompt,
  SCENE_PLAN_ADDENDUM,
  SCENE_REVISION_ADDENDUM,
  SCENE_SYSTEM_PROMPT,
  type LessonInput,
} from "./prompts";
import {
  isTransientProviderError,
  LlmProviderError,
  type LlmMessage,
  type LlmProvider,
} from "./provider";

export type SceneProgressStage = "planning" | "building" | "checking" | "laying-out";

export type SceneProgressEvent = {
  stage: SceneProgressStage;
  message: string;
  attempt?: number;
};

export type SceneGenerationOutcome =
  | {
      ok: true;
      scene: Scene;
      positioned: PositionedScene;
      attempts: number;
    }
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
  | {
      ok: false;
      reason: "aborted";
      message: string;
      attempts: number;
    };

export type GenerateSceneOptions = {
  provider: LlmProvider;
  input: LessonInput;
  sessionId: string;
  signal?: AbortSignal;
  onProgress?: (event: SceneProgressEvent) => void;
  /** Number of repair attempts after the first try. Default 2 (3 attempts total). */
  maxRetries?: number;
  timeoutMs?: number;
  retryDelayMs?: number;
  /** "revise" updates an existing scene for a follow-up question. */
  mode?: "create" | "revise";
  baseScene?: Scene;
  question?: string;
  /** Outline-first plan: when provided, the scene must conform to this plan. */
  plan?: LessonPlan;
  /** In revise mode, the new chapter that must be appended exactly (steps included). */
  newChapter?: LessonChapter;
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
 * Generates a scene script, validates it, sends errors back to the model for
 * up to maxRetries repairs, and computes the layout once before playback.
 * Provider failures are retried only when they are temporary.
 */
export async function generateValidatedScene(
  options: GenerateSceneOptions,
): Promise<SceneGenerationOutcome> {
  const {
    provider,
    input,
    sessionId,
    signal,
    onProgress,
    maxRetries = 2,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    retryDelayMs = DEFAULT_RETRY_DELAY_MS,
    mode = "create",
    baseScene,
    question,
    plan,
    newChapter,
  } = options;

  if (signal?.aborted) {
    return { ok: false, reason: "aborted", message: "Generation was cancelled.", attempts: 0 };
  }

  const revising = mode === "revise";
  if (revising && (!baseScene || !question?.trim())) {
    return {
      ok: false,
      reason: "validation",
      message: "A follow-up scene revision needs the current scene and the question.",
      errors: ["Missing base scene or follow-up question."],
      attempts: 0,
    };
  }

  const totalAttempts = Math.max(1, Math.floor(maxRetries) + 1);
  const emit = (event: SceneProgressEvent) => onProgress?.(event);
  const systemPrompt = [
    SCENE_SYSTEM_PROMPT,
    plan ? SCENE_PLAN_ADDENDUM : null,
    revising ? SCENE_REVISION_ADDENDUM : null,
  ]
    .filter(Boolean)
    .join("\n\n");

  if (!plan) {
    emit({
      stage: "planning",
      message: revising ? "Planning the update" : "Planning the explanation",
      attempt: 1,
    });
  }

  const messages: LlmMessage[] = [
    {
      role: "user",
      content: plan
        ? buildSceneFromPlanUserPrompt({
            input,
            plan,
            mode: revising ? "revise" : "create",
            baseScene,
            question: question?.trim(),
            newChapter,
          })
        : revising
          ? buildSceneRevisionUserPrompt(input, baseScene!, question!.trim())
          : buildSceneUserPrompt(input),
    },
  ];

  let attempt = 0;

  while (attempt < totalAttempts) {
    attempt += 1;
    emit({
      stage: "building",
      message:
        attempt === 1
          ? revising
            ? "Updating the scene"
            : "Building the scene"
          : revising
            ? `Rebuilding the update with the checker's feedback (attempt ${attempt})`
            : `Rebuilding with the checker's feedback (attempt ${attempt})`,
      attempt,
    });

    let raw: string;
    const requestSignal = createRequestSignal(signal, timeoutMs);
    try {
      raw = await provider.generateJson({
        system: systemPrompt,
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
              "The AI provider failed unexpectedly. Please try again.",
            );

      if (mapped.code === "aborted" || signal?.aborted) {
        return {
          ok: false,
          reason: "aborted",
          message: "Generation was cancelled.",
          attempts: attempt,
        };
      }

      if (isTransientProviderError(mapped) && attempt < totalAttempts) {
        const continued = await wait(retryDelayMs * attempt, signal);
        if (!continued) {
          return {
            ok: false,
            reason: "aborted",
            message: "Generation was cancelled.",
            attempts: attempt,
          };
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

    const parsed = parseSceneJson(raw);
    let errors: string[] = [];
    let acceptedScene: Scene | null = null;

    if (!parsed.success) {
      errors = [parsed.error];
    } else {
      const validation = validateScene(parsed.value);
      if (validation.success) {
        const continuityErrors =
          revising && baseScene ? validateSceneContinuity(baseScene, validation.scene) : [];
        const planErrors = plan ? validateSceneAgainstPlan(validation.scene, plan) : [];
        const allErrors = [...continuityErrors, ...planErrors];
        if (allErrors.length === 0) {
          acceptedScene = validation.scene;
        } else {
          errors = allErrors;
        }
      } else {
        errors = validation.errors;
      }
    }

    if (acceptedScene) {
      let finalScene = acceptedScene;

      if (plan) {
        const craftIssues = assessSceneCraft(acceptedScene, plan);
        if (craftIssues.length > 0) {
          // One self-review polish pass. It never replaces a valid scene with an
          // invalid one, and it only runs when deterministic checks find issues.
          attempt += 1;
          emit({
            stage: "checking",
            message: "Running a craft review of the scene",
            attempt,
          });
          const reviewMessages: LlmMessage[] = [
            ...messages,
            { role: "assistant", content: raw.slice(0, MAX_RAW_OUTPUT_IN_REPAIR) },
            { role: "user", content: buildSceneCraftReviewMessage(craftIssues) },
          ];
          let reviewRaw: string | null = null;
          try {
            reviewRaw = await provider.generateJson({
              system: systemPrompt,
              messages: reviewMessages,
              sessionId,
              signal: createRequestSignal(signal, timeoutMs),
            });
          } catch (error) {
            const mapped =
              error instanceof LlmProviderError
                ? error
                : new LlmProviderError(
                    "upstream",
                    "The AI provider failed during the craft review.",
                  );
            if (mapped.code === "aborted" || signal?.aborted) {
              return {
                ok: false,
                reason: "aborted",
                message: "Generation was cancelled.",
                attempts: attempt,
              };
            }
          }

          if (reviewRaw) {
            const reviewParsed = parseSceneJson(reviewRaw);
            if (reviewParsed.success) {
              const reviewValidation = validateScene(reviewParsed.value);
              if (reviewValidation.success) {
                const reviewContinuity =
                  revising && baseScene
                    ? validateSceneContinuity(baseScene, reviewValidation.scene)
                    : [];
                const reviewPlanErrors = validateSceneAgainstPlan(reviewValidation.scene, plan);
                if (reviewContinuity.length === 0 && reviewPlanErrors.length === 0) {
                  finalScene = reviewValidation.scene;
                }
              }
            }
          }
        }
      }

      emit({
        stage: "checking",
        message: revising ? "Updated scene passed validation" : "Scene passed validation",
        attempt,
      });
      emit({ stage: "laying-out", message: "Setting the stage", attempt });
      try {
        const positioned = await layoutScene(finalScene);
        return {
          ok: true,
          scene: finalScene,
          positioned,
          attempts: attempt,
        };
      } catch {
        return {
          ok: false,
          reason: "validation",
          message: "The scene passed validation but could not be laid out.",
          errors: ["Layout failed. Try simplifying the diagram connections."],
          attempts: attempt,
        };
      }
    }

    const issueSummary = `${errors.length} issue${errors.length === 1 ? "" : "s"}`;

    if (attempt < totalAttempts) {
      emit({
        stage: "checking",
        message: `Found ${issueSummary} — asking for a fix`,
        attempt,
      });
      messages.push({
        role: "assistant",
        content: raw.slice(0, MAX_RAW_OUTPUT_IN_REPAIR),
      });
      messages.push({ role: "user", content: buildSceneRetryMessage(errors) });
      continue;
    }

    emit({
      stage: "checking",
      message: `Found ${issueSummary} after ${attempt} attempts`,
      attempt,
    });
    return {
      ok: false,
      reason: "validation",
      message: `The scene did not pass validation after ${attempt} attempts.`,
      errors,
      attempts: attempt,
    };
  }

  return {
    ok: false,
    reason: "provider",
    message: "The AI provider did not return a usable scene.",
    code: "upstream",
    attempts: attempt,
  };
}
