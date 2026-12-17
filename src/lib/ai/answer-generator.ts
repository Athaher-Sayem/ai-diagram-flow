import type { AnswerPlanSection } from "@/lib/lessons/events";
import type { LessonPlan } from "@/lib/lessons/plan";
import type { AnswerSection, LessonTurn } from "@/lib/lessons/types";
import type { Scene } from "@/lib/scene/schema";
import { createSectionStreamParser, type SectionDelta } from "./answer-parser";
import { ANSWER_SYSTEM_PROMPT, buildAnswerUserPrompt } from "./answer-prompts";
import {
  LlmProviderError,
  type LlmMessage,
  type LlmProvider,
} from "./provider";

export type AnswerMode = "initial" | "followup";

export type GenerateAnswerOptions = {
  provider: LlmProvider;
  sessionId: string;
  signal?: AbortSignal;
  mode: AnswerMode;
  topic: string;
  material?: string | null;
  /** null when the diagram failed and the written answer streams on its own. */
  scene: Scene | null;
  plan: AnswerPlanSection[];
  /** Full outline plan when available; enriches the prompt with chapters/takeaways/checkpoints. */
  lessonPlan?: LessonPlan | null;
  question?: string | null;
  previousTurns?: LessonTurn[];
  timeoutMs?: number;
  onDelta?: (sectionId: string, delta: string) => void;
};

export type AnswerOutcome =
  | { ok: true; sections: AnswerSection[]; followUps: string[] }
  | {
      ok: false;
      reason: "provider" | "aborted";
      message: string;
      code?: string;
    };

const DEFAULT_ANSWER_TIMEOUT_MS = 120_000;
const MAX_CONTEXT_CHARS = 14_000;

function makeTimeoutSignal(callerSignal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeout = AbortSignal.timeout(Math.max(1, timeoutMs));
  return callerSignal ? AbortSignal.any([callerSignal, timeout]) : timeout;
}

function mapAnswerError(
  error: unknown,
  callerSignal: AbortSignal | undefined,
): { reason: "provider" | "aborted"; message: string; code: string } {
  if (error instanceof LlmProviderError) {
    if (error.code === "aborted" || callerSignal?.aborted) {
      return {
        reason: "aborted",
        message: "Writing the answer was cancelled.",
        code: "aborted",
      };
    }
    return { reason: "provider", message: error.message, code: error.code };
  }
  if (callerSignal?.aborted) {
    return {
      reason: "aborted",
      message: "Writing the answer was cancelled.",
      code: "aborted",
    };
  }
  return {
    reason: "provider",
    message: "The AI provider failed while writing the answer. Please try again.",
    code: "upstream",
  };
}

/**
 * Streams a sectioned Markdown answer from the provider. Deltas are forwarded
 * as they arrive; the returned sections contain the complete bodies. In
 * initial mode, one repair pass fills sections the model left empty.
 */
export async function generateAnswer(options: GenerateAnswerOptions): Promise<AnswerOutcome> {
  const {
    provider,
    sessionId,
    signal,
    mode,
    topic,
    material,
    scene,
    plan,
    lessonPlan,
    question,
    previousTurns,
    timeoutMs = DEFAULT_ANSWER_TIMEOUT_MS,
    onDelta,
  } = options;

  if (signal?.aborted) {
    return { ok: false, reason: "aborted", message: "Writing the answer was cancelled.", code: "aborted" };
  }
  if (plan.length === 0) {
    return {
      ok: false,
      reason: "provider",
      message: "This lesson has no answer sections to write.",
      code: "upstream",
    };
  }

  const bodies = new Map<string, string>();
  const applyDeltas = (deltas: SectionDelta[]) => {
    for (const item of deltas) {
      bodies.set(item.sectionId, (bodies.get(item.sectionId) ?? "") + item.delta);
      onDelta?.(item.sectionId, item.delta);
    }
  };

  const userPrompt = buildAnswerUserPrompt({
    mode,
    topic,
    material,
    scene: scene ?? null,
    plan,
    lessonPlan: lessonPlan ?? null,
    question,
    previousTurns,
  });
  const messages: LlmMessage[] = [{ role: "user", content: userPrompt }];

  const firstParser = createSectionStreamParser(plan.map((section) => section.id));
  const firstRaw = { text: "" };
  const firstSignal = makeTimeoutSignal(signal, timeoutMs);
  let lastStreamError: unknown;
  try {
    for await (const chunk of provider.streamText({
      system: ANSWER_SYSTEM_PROMPT,
      messages,
      sessionId,
      signal: firstSignal,
    })) {
      firstRaw.text += chunk;
      applyDeltas(firstParser.push(chunk));
    }
    applyDeltas(firstParser.finish());
  } catch (error) {
    lastStreamError = error;
  }

  if (lastStreamError !== undefined) {
    const mapped = mapAnswerError(lastStreamError, signal);
    return { ok: false, ...mapped };
  }

  let followUps = firstParser.getFollowUps();

  const missingSections =
    mode === "initial"
      ? plan.filter((section) => !(bodies.get(section.id) ?? "").trim())
      : [];

  if (missingSections.length > 0) {
    const missingIds = missingSections.map((section) => section.id);
    const repairParser = createSectionStreamParser(missingIds);
    const repairMessages: LlmMessage[] = [
      ...messages,
      { role: "assistant", content: firstRaw.text.slice(0, MAX_CONTEXT_CHARS) },
      {
        role: "user",
        content: [
          `Your previous answer left these required sections missing or empty: ${missingIds.join(", ")}.`,
          "Write ONLY those sections now, using their exact [[SECTION:id]] markers, then add [[FOLLOWUPS]] with three short follow-up questions. Do not repeat the sections that were already complete.",
        ].join("\n\n"),
      },
    ];
    const repairSignal = makeTimeoutSignal(signal, timeoutMs);
    try {
      for await (const chunk of provider.streamText({
        system: ANSWER_SYSTEM_PROMPT,
        messages: repairMessages,
        sessionId,
        signal: repairSignal,
      })) {
        applyDeltas(repairParser.push(chunk));
      }
      applyDeltas(repairParser.finish());
      const repairFollowUps = repairParser.getFollowUps();
      if (repairFollowUps.length > 0) followUps = repairFollowUps;
    } catch (error) {
      const mapped = mapAnswerError(error, signal);
      if (mapped.reason === "aborted") return { ok: false, ...mapped };
      // Keep the complete sections we already streamed; the missing ones are omitted.
    }
  }

  const sections: AnswerSection[] = plan
    .map((section) => ({
      id: section.id,
      heading: section.heading,
      stepIds: section.stepIds,
      body: (bodies.get(section.id) ?? "").trim(),
    }))
    .filter((section) => section.body.length > 0);

  if (sections.length === 0) {
    return {
      ok: false,
      reason: "provider",
      message: "The AI provider returned an empty answer. Please try again.",
      code: "upstream",
    };
  }

  return { ok: true, sections, followUps };
}
