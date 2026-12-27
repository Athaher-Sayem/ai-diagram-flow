import { randomUUID } from "node:crypto";
import { AI_NOT_CONFIGURED_MESSAGE, getProvider } from "@/lib/ai";
import { generateAnswer } from "@/lib/ai/answer-generator";
import { planFollowUp } from "@/lib/ai/followup-planner";
import { LlmProviderError } from "@/lib/ai/provider";
import { generateValidatedScene } from "@/lib/ai/scene-generator";
import { checkDailyAiLimit } from "@/lib/http/daily-limit";
import { checkScopeRateLimit, rateLimitResponse } from "@/lib/http/rate-limit";
import { createSseResponse } from "@/lib/http/sse-response";
import type { LessonEventMap, LessonEventName } from "@/lib/lessons/events";
import { getExampleLessonById } from "@/lib/lessons/examples";
import { parseFollowUpRequest } from "@/lib/lessons/input";
import {
  appendChapterToPlan,
  buildLegacyLessonPlan,
  lessonPlanAnswerSections,
  type LessonPlan,
} from "@/lib/lessons/plan";
import { getLessonRepository, type StoredLesson } from "@/lib/lessons/store";
import type { LessonTurn } from "@/lib/lessons/types";
import { resolveVisitor, visitorCookieHeader } from "@/lib/lessons/visitor";
import { sameSceneContent } from "@/lib/scene/validate";

export const runtime = "nodejs";
export const maxDuration = 300;

type RouteContext = { params: Promise<{ id: string }> };

function transientCode(code: string | undefined): boolean {
  return (
    code === "network" ||
    code === "timeout" ||
    code === "upstream" ||
    code === "rate_limit"
  );
}

/**
 * POST /api/lessons/:id/follow-up
 * Body: { question: string }.
 * Plans the follow-up first: most questions can be answered from the existing
 * scene with no scene revision call (fast path). When new steps are genuinely
 * needed, one new chapter (1–3 steps) is appended to the plan and the scene is
 * revised without changing existing steps, then a follow-up answer streams.
 */
export async function POST(request: Request, context: RouteContext): Promise<Response> {
  const { id } = await context.params;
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
      message: "Send a JSON body with a question field.",
    });
  }

  const parsed = parseFollowUpRequest(body);
  if (!parsed.ok) return jsonError(400, { code: parsed.code, message: parsed.message });

  const limit = await checkScopeRateLimit("followup", request, visitor.visitorId);
  if (!limit.allowed) return rateLimitResponse(limit, { "Set-Cookie": cookie });

  const repository = getLessonRepository();
  const stored = await repository.get(id);
  let base: StoredLesson | null = stored;
  let isExampleBase = false;

  if (!base) {
    const example = await getExampleLessonById(id);
    if (example) {
      const timestamp = new Date().toISOString();
      base = {
        id,
        topic: example.lesson.topic,
        material: example.lesson.material ?? null,
        scene: example.lesson.positioned.scene,
        positioned: example.lesson.positioned,
        turns: structuredClone(example.lesson.turns),
        plan:
          example.lesson.plan ??
          buildLegacyLessonPlan({
            scene: example.lesson.positioned.scene,
            turns: example.lesson.turns,
          }),
        sessionId: `ses_${randomUUID().replace(/-/g, "")}`,
        createdAt: timestamp,
        updatedAt: timestamp,
        sourceExampleId: id,
      };
      isExampleBase = true;
    }
  }

  if (!base) {
    return jsonError(404, {
      code: "not_found",
      message: "This lesson is no longer available. Generate it again to ask a follow-up.",
    });
  }

  const stopped = await checkDailyAiLimit(repository, { "Set-Cookie": cookie });
  if (stopped) return stopped;

  const lesson = base;
  const basePlan =
    lesson.plan ?? buildLegacyLessonPlan({ scene: lesson.scene, turns: lesson.turns });
  const targetId = isExampleBase ? randomUUID() : lesson.id;

  return createSseResponse(
    async (emitRaw) => {
      const send = <K extends LessonEventName>(event: K, data: LessonEventMap[K]) => {
        emitRaw(event, data);
      };

      send("meta", { lessonId: targetId, cached: false });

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
        send("done", { lessonId: targetId, saved: false });
        return;
      }

      const planOutcome = await planFollowUp({
        provider,
        plan: basePlan,
        scene: lesson.scene,
        question: parsed.question,
        sessionId: lesson.sessionId,
        signal: request.signal,
        onProgress: (event) => send("progress", event),
      });

      if (!planOutcome.ok && planOutcome.reason === "aborted") return;

      if (!planOutcome.ok) {
        send("error", {
          scope: "generation",
          message: planOutcome.message,
          code: planOutcome.code,
          retryable: transientCode(planOutcome.code),
        });
        send("done", { lessonId: targetId, saved: false });
        return;
      }

      let scene = lesson.scene;
      let positioned = lesson.positioned;
      let effectivePlan: LessonPlan = basePlan;
      let sceneChanged = false;

      if (planOutcome.decision.needsSceneChange) {
        const appended = appendChapterToPlan(basePlan, planOutcome.decision.chapter);
        if (appended.ok) {
          const nextPlan = appended.plan;
          const revision = await generateValidatedScene({
            provider,
            input: { topic: lesson.topic, material: lesson.material },
            sessionId: lesson.sessionId,
            signal: request.signal,
            mode: "revise",
            baseScene: lesson.scene,
            plan: nextPlan,
            newChapter: planOutcome.decision.chapter,
            question: parsed.question,
            onProgress: (event) => send("progress", event),
          });

          if (!revision.ok && revision.reason === "aborted") return;

          if (!revision.ok && revision.reason === "provider") {
            send("error", {
              scope: "generation",
              message: revision.message,
              code: revision.code,
              retryable: transientCode(revision.code),
            });
            send("done", { lessonId: targetId, saved: false });
            return;
          }

          if (revision.ok && !sameSceneContent(lesson.scene, revision.scene)) {
            scene = revision.scene;
            positioned = revision.positioned;
            effectivePlan = nextPlan;
            sceneChanged = true;
            send("plan-ready", { plan: effectivePlan });
            send("scene-ready", { lessonId: targetId, scene, positioned });
          }
        }
      }

      if (!sceneChanged) {
        send("progress", {
          stage: "answering",
          message: "Answering with the current scene",
        });
      }
      send("progress", { stage: "answering", message: "Writing the follow-up answer" });

      const planSections = lessonPlanAnswerSections(effectivePlan);
      const turnIndex = lesson.turns.length;
      send("answer-plan", { turnIndex, sections: planSections });

      const answerOutcome = await generateAnswer({
        provider,
        sessionId: lesson.sessionId,
        signal: request.signal,
        mode: "followup",
        topic: lesson.topic,
        material: lesson.material,
        scene,
        plan: planSections,
        lessonPlan: effectivePlan,
        question: parsed.question,
        previousTurns: lesson.turns,
        onDelta: (sectionId, delta) => {
          send("answer-delta", { turnIndex, sectionId, delta });
        },
      });

      if (!answerOutcome.ok && answerOutcome.reason === "aborted") return;

      if (!answerOutcome.ok) {
        send("error", {
          scope: "answer",
          message: answerOutcome.message,
          code: answerOutcome.code,
          retryable: transientCode(answerOutcome.code) || answerOutcome.code === "upstream",
        });
        send("done", { lessonId: targetId, saved: false });
        return;
      }

      const timestamp = new Date().toISOString();
      const turn: LessonTurn = {
        id: randomUUID(),
        question: parsed.question,
        sections: answerOutcome.sections,
        followUps: answerOutcome.followUps,
        createdAt: timestamp,
      };
      const turns = [...lesson.turns, turn];

      let saved = false;
      try {
        if (isExampleBase) {
          await repository.insert({
            id: targetId,
            topic: lesson.topic,
            material: lesson.material,
            scene,
            positioned,
            turns,
            plan: effectivePlan,
            sessionId: lesson.sessionId,
            createdAt: timestamp,
            updatedAt: timestamp,
            sourceExampleId: lesson.sourceExampleId ?? lesson.id,
            ownerId: visitor.visitorId,
          });
          saved = true;
        } else {
          const updated = await repository.update(lesson.id, {
            scene,
            positioned,
            turns,
            plan: effectivePlan,
            updatedAt: timestamp,
            sessionId: lesson.sessionId,
          });
          saved = Boolean(updated);
        }
      } catch (error) {
        console.error(
          "[lessons] could not save follow-up:",
          error instanceof Error ? error.name : "unknown",
        );
      }

      send("answer-done", {
        turnIndex,
        followUps: answerOutcome.followUps,
        sections: answerOutcome.sections,
      });
      send("done", { lessonId: targetId, saved, diagramFailed: false });
    },
    { headers: { "Set-Cookie": cookie } },
  );
}
