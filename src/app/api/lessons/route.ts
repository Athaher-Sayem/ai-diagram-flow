import { randomUUID } from "node:crypto";
import { AI_NOT_CONFIGURED_MESSAGE, getProvider } from "@/lib/ai";
import { generateAnswer } from "@/lib/ai/answer-generator";
import { generateLessonPlan } from "@/lib/ai/plan-generator";
import { LlmProviderError } from "@/lib/ai/provider";
import { generateValidatedScene } from "@/lib/ai/scene-generator";
import {
  readCachedLesson,
  toCachedContent,
  writeCachedLesson,
  type CachedLessonContent,
} from "@/lib/cache/lesson-cache";
import { checkDailyAiLimit } from "@/lib/http/daily-limit";
import { checkScopeRateLimit, rateLimitResponse } from "@/lib/http/rate-limit";
import { createSseResponse } from "@/lib/http/sse-response";
import type { LessonEventMap, LessonEventName } from "@/lib/lessons/events";
import { parseLessonRequest } from "@/lib/lessons/input";
import {
  buildLegacyLessonPlan,
  lessonPlanAnswerSections,
  type LessonPlan,
} from "@/lib/lessons/plan";
import { getLessonRepository, type StoredLesson } from "@/lib/lessons/store";
import { computeTopicHash } from "@/lib/lessons/topic-hash";
import type { LessonTurn } from "@/lib/lessons/types";
import { resolveVisitor, visitorCookieHeader } from "@/lib/lessons/visitor";
import type { PositionedScene } from "@/lib/scene/layout";
import type { Scene } from "@/lib/scene/schema";

export const runtime = "nodejs";
export const maxDuration = 300;

function transientCode(code: string | undefined): boolean {
  return (
    code === "network" ||
    code === "timeout" ||
    code === "upstream" ||
    code === "rate_limit"
  );
}

function cloneInitialTurn(turn: LessonTurn, timestamp: string): LessonTurn {
  return {
    ...structuredClone(turn),
    id: randomUUID(),
    createdAt: timestamp,
  };
}

/**
 * POST /api/lessons
 * Body: { input: string, template?: "auto" | Template }.
 * Outline-first pipeline: a validated lesson plan (chapters, checkpoints, step
 * skeleton, template) is emitted first, then scene generation and the written
 * answer run in parallel from that plan. Repeated topics are served from the
 * topic cache / saved database copy without calling the provider.
 */
export async function POST(request: Request): Promise<Response> {
  const visitor = resolveVisitor(request);
  const cookie = visitorCookieHeader(request, visitor.visitorId);
  const jsonError = (status: number, error: { code: string; message: string }) =>
    Response.json(
      { error },
      { status, headers: { "Set-Cookie": cookie, "Cache-Control": "no-store" } },
    );

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, {
      code: "invalid_json",
      message: "Send a JSON body with an input field.",
    });
  }

  const parsed = parseLessonRequest(body);
  if (!parsed.ok) {
    return jsonError(400, { code: parsed.code, message: parsed.message });
  }
  const { input, template } = parsed;

  const limit = await checkScopeRateLimit("generate", request, visitor.visitorId);
  if (!limit.allowed) return rateLimitResponse(limit, { "Set-Cookie": cookie });

  const repository = getLessonRepository();
  const topicHash = computeTopicHash(input, template);
  const lessonId = randomUUID();
  const sessionId = `ses_${randomUUID().replace(/-/g, "")}`;
  const sseOptions = { headers: { "Set-Cookie": cookie } };

  // 1) Redis/memory topic cache. 2) Saved database copy (durable fallback when
  // Redis is not configured, e.g. serverless instances without Upstash).
  let cached: CachedLessonContent | null = await readCachedLesson(topicHash);
  let fromDatabase = false;
  if (!cached) {
    try {
      const stored = await repository.findByTopicHash(topicHash);
      if (stored) {
        const content = toCachedContent(stored);
        if (content.turns.length > 0) {
          cached = content;
          fromDatabase = true;
        }
      }
    } catch (error) {
      console.error(
        "[lessons] topic lookup failed:",
        error instanceof Error ? error.name : "unknown",
      );
    }
  }

  if (cached) {
    const content = cached;
    if (fromDatabase) await writeCachedLesson(topicHash, content);

    return createSseResponse(async (emitRaw) => {
      const send = <K extends LessonEventName>(event: K, data: LessonEventMap[K]) => {
        emitRaw(event, data);
      };

      const effectivePlan =
        content.plan ??
        buildLegacyLessonPlan({ scene: content.scene, turns: content.turns });
      const planSections = lessonPlanAnswerSections(effectivePlan);

      send("meta", { lessonId, cached: true });
      send("plan-ready", { plan: effectivePlan });
      send("scene-ready", {
        lessonId,
        scene: content.scene,
        positioned: content.positioned,
      });

      const timestamp = new Date().toISOString();
      const sourceTurn = content.turns.find((turn) => turn.question === null) ?? content.turns[0];
      const turns: LessonTurn[] = sourceTurn ? [cloneInitialTurn(sourceTurn, timestamp)] : [];
      const sections = turns[0]?.sections ?? [];
      const followUps = turns[0]?.followUps ?? [];

      send("answer-plan", { turnIndex: 0, sections: planSections });
      send("answer-done", { turnIndex: 0, followUps, sections });

      let saved = false;
      try {
        await repository.insert({
          id: lessonId,
          // Keep the canonical stored topic so repeated prompts with different
          // casing/whitespace show a consistent title in history and shares.
          topic: content.topic,
          topicHash,
          material: input.material ?? null,
          scene: content.scene,
          positioned: content.positioned,
          turns,
          plan: effectivePlan,
          sessionId,
          createdAt: timestamp,
          updatedAt: timestamp,
          ownerId: visitor.visitorId,
        });
        saved = true;
      } catch (error) {
        console.error(
          "[lessons] could not save cached lesson:",
          error instanceof Error ? error.name : "unknown",
        );
      }

      send("done", { lessonId, saved, cached: true, diagramFailed: false });
    }, sseOptions);
  }

  const stopped = await checkDailyAiLimit(repository, { "Set-Cookie": cookie });
  if (stopped) return stopped;

  return createSseResponse(async (emitRaw) => {
    const send = <K extends LessonEventName>(event: K, data: LessonEventMap[K]) => {
      emitRaw(event, data);
    };

    send("meta", { lessonId, cached: false });

    let provider;
    try {
      provider = getProvider();
    } catch (error) {
      const mapped =
        error instanceof LlmProviderError
          ? error
          : new LlmProviderError("config", AI_NOT_CONFIGURED_MESSAGE);
      send("error", {
        scope: "generation",
        message: mapped.message,
        code: mapped.code,
        retryable: false,
      });
      send("done", { lessonId, saved: false });
      return;
    }

    const planOutcome = await generateLessonPlan({
      provider,
      input,
      templateOverride: template,
      sessionId,
      signal: request.signal,
      onProgress: (event) => send("progress", event),
    });

    if (!planOutcome.ok && planOutcome.reason === "aborted") return;

    if (!planOutcome.ok && planOutcome.reason === "provider") {
      send("error", {
        scope: "generation",
        message: planOutcome.message,
        code: planOutcome.code,
        retryable: transientCode(planOutcome.code),
      });
      send("done", { lessonId, saved: false });
      return;
    }

    if (!planOutcome.ok) {
      send("error", {
        scope: "generation",
        message:
          "The lesson plan did not pass validation after 3 attempts. Please try again with a slightly narrower topic.",
        code: "plan_validation",
        retryable: true,
      });
      send("done", { lessonId, saved: false });
      return;
    }

    const plan: LessonPlan = planOutcome.plan;
    const planSections = lessonPlanAnswerSections(plan);

    send("plan-ready", { plan });
    send("answer-plan", { turnIndex: 0, sections: planSections });
    send("progress", {
      stage: "answering",
      message: "Writing the chapters while the scene is drawn",
    });

    let scene: Scene | null = null;
    let scenePositioned: PositionedScene | null = null;
    let diagramError: string | null = null;

    const sceneTask = generateValidatedScene({
      provider,
      input,
      sessionId,
      signal: request.signal,
      plan,
      onProgress: (event) => send("progress", event),
    }).then((outcome) => {
      if (outcome.ok) {
        scene = outcome.scene;
        scenePositioned = outcome.positioned;
        send("scene-ready", {
          lessonId,
          scene: outcome.scene,
          positioned: outcome.positioned,
        });
      } else if (outcome.reason !== "aborted") {
        diagramError =
          outcome.reason === "validation"
            ? `${outcome.message} The diagram was not shown so a broken animation never plays.`
            : `${outcome.message} The written answer is still shown without a diagram.`;
        send("diagram-error", { message: diagramError });
      }
      return outcome;
    });

    const answerTask = generateAnswer({
      provider,
      sessionId,
      signal: request.signal,
      mode: "initial",
      topic: input.topic,
      material: input.material ?? null,
      scene: null,
      plan: planSections,
      lessonPlan: plan,
      onDelta: (sectionId, delta) => {
        send("answer-delta", { turnIndex: 0, sectionId, delta });
      },
    });

    const [, answerOutcome] = await Promise.all([sceneTask, answerTask]);

    if (request.signal.aborted) return;

    if (!answerOutcome.ok) {
      if (answerOutcome.reason === "aborted") return;
      send("error", {
        scope: "answer",
        message: answerOutcome.message,
        code: answerOutcome.code,
        retryable: transientCode(answerOutcome.code) || answerOutcome.code === "upstream",
      });
      send("done", { lessonId, saved: false, diagramFailed: Boolean(diagramError) });
      return;
    }

    const timestamp = new Date().toISOString();
    const turn: LessonTurn = {
      id: randomUUID(),
      question: null,
      sections: answerOutcome.sections,
      followUps: answerOutcome.followUps,
      createdAt: timestamp,
    };

    let saved = false;
    if (scene && scenePositioned) {
      const sceneToSave = scene;
      const positionedToSave = scenePositioned;
      const record: StoredLesson = {
        id: lessonId,
        topic: input.topic,
        topicHash,
        material: input.material ?? null,
        scene: sceneToSave,
        positioned: positionedToSave,
        turns: [turn],
        plan,
        sessionId,
        createdAt: timestamp,
        updatedAt: timestamp,
        ownerId: visitor.visitorId,
      };
      try {
        await repository.insert(record);
        saved = true;
      } catch (error) {
        console.error(
          "[lessons] could not save lesson:",
          error instanceof Error ? error.name : "unknown",
        );
      }
      await writeCachedLesson(topicHash, {
        topic: input.topic,
        material: input.material ?? null,
        scene: sceneToSave,
        positioned: positionedToSave,
        turns: [turn],
        plan,
      });
    }

    send("answer-done", {
      turnIndex: 0,
      followUps: answerOutcome.followUps,
      sections: answerOutcome.sections,
    });
    send("done", {
      lessonId,
      saved,
      cached: false,
      diagramFailed: Boolean(diagramError),
    });
  }, sseOptions);
}
