import { randomUUID } from "node:crypto";
import { getProvider } from "@/lib/ai";
import { generateAnswer } from "@/lib/ai/answer-generator";
import { LlmProviderError } from "@/lib/ai/provider";
import { generateValidatedScene } from "@/lib/ai/scene-generator";
import { buildAnswerPlan } from "@/lib/answers/plan";
import {
  readCachedLesson,
  toCachedContent,
  writeCachedLesson,
  type CachedLessonContent,
} from "@/lib/cache/lesson-cache";
import { checkScopeRateLimit, rateLimitResponse } from "@/lib/http/rate-limit";
import { createSseResponse } from "@/lib/http/sse-response";
import type { LessonEventMap, LessonEventName } from "@/lib/lessons/events";
import { parseLessonRequest } from "@/lib/lessons/input";
import { getLessonRepository, type StoredLesson } from "@/lib/lessons/store";
import { computeTopicHash } from "@/lib/lessons/topic-hash";
import type { LessonTurn } from "@/lib/lessons/types";
import { resolveVisitor, visitorCookieHeader } from "@/lib/lessons/visitor";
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
 * Body: { input: string } — a topic or pasted study material.
 * Streams real progress, the validated scene, the written answer, and saves
 * the finished lesson for follow-ups. Repeated topics are served from the
 * topic cache (or the saved database copy) without calling the AI provider.
 * The API key never leaves the server.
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
  const { input } = parsed;

  const limit = await checkScopeRateLimit("generate", request, visitor.visitorId);
  if (!limit.allowed) return rateLimitResponse(limit, { "Set-Cookie": cookie });

  const repository = getLessonRepository();
  const topicHash = computeTopicHash(input);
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

      send("meta", { lessonId, cached: true });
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

      send("answer-plan", {
        turnIndex: 0,
        sections: sections.map((section) => ({
          id: section.id,
          heading: section.heading,
          stepIds: section.stepIds,
        })),
      });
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
          : new LlmProviderError(
              "config",
              "The AI provider is not configured on the server. Add OPENCODE_API_KEY to the server environment.",
            );
      send("error", {
        scope: "generation",
        message: mapped.message,
        code: mapped.code,
        retryable: false,
      });
      send("done", { lessonId, saved: false });
      return;
    }

    const sceneOutcome = await generateValidatedScene({
      provider,
      input,
      sessionId,
      signal: request.signal,
      onProgress: (event) => send("progress", event),
    });

    if (!sceneOutcome.ok && sceneOutcome.reason === "aborted") return;

    if (!sceneOutcome.ok && sceneOutcome.reason === "provider") {
      send("error", {
        scope: "generation",
        message: sceneOutcome.message,
        code: sceneOutcome.code,
        retryable: transientCode(sceneOutcome.code),
      });
      send("done", { lessonId, saved: false });
      return;
    }

    let scene: Scene | null = null;
    let diagramError: string | null = null;
    let sceneForAnswer: Scene | null = null;
    let plan = [{ id: "answer", heading: "Answer", stepIds: [] as string[] }];

    if (sceneOutcome.ok) {
      scene = sceneOutcome.scene;
      sceneForAnswer = sceneOutcome.scene;
      plan = buildAnswerPlan(scene);
      send("scene-ready", {
        lessonId,
        scene,
        positioned: sceneOutcome.positioned,
      });
    } else if (!sceneOutcome.ok) {
      diagramError = `${sceneOutcome.message} The diagram was not shown so a broken animation never plays.`;
      send("diagram-error", { message: diagramError });
    }

    send("progress", {
      stage: "answering",
      message: scene ? "Writing the written answer" : "Writing the written answer instead",
    });
    send("answer-plan", { turnIndex: 0, sections: plan });

    const answerOutcome = await generateAnswer({
      provider,
      sessionId,
      signal: request.signal,
      mode: "initial",
      topic: input.topic,
      material: input.material ?? null,
      scene: sceneForAnswer,
      plan,
      onDelta: (sectionId, delta) => {
        send("answer-delta", { turnIndex: 0, sectionId, delta });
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
    if (scene && sceneOutcome.ok) {
      const record: StoredLesson = {
        id: lessonId,
        topic: input.topic,
        topicHash,
        material: input.material ?? null,
        scene,
        positioned: sceneOutcome.positioned,
        turns: [turn],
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
        scene,
        positioned: sceneOutcome.positioned,
        turns: [turn],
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
