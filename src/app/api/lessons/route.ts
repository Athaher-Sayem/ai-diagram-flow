import { randomUUID } from "node:crypto";
import { getProvider } from "@/lib/ai";
import { generateAnswer } from "@/lib/ai/answer-generator";
import { LlmProviderError } from "@/lib/ai/provider";
import { generateValidatedScene } from "@/lib/ai/scene-generator";
import { buildAnswerPlan } from "@/lib/answers/plan";
import { createSseResponse } from "@/lib/http/sse-response";
import type { LessonEventMap, LessonEventName } from "@/lib/lessons/events";
import { parseLessonRequest } from "@/lib/lessons/input";
import { getLessonRepository, type StoredLesson } from "@/lib/lessons/store";
import type { LessonTurn } from "@/lib/lessons/types";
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

/**
 * POST /api/lessons
 * Body: { input: string } — a topic or pasted study material.
 * Streams real progress, the validated scene, the written answer, and saves
 * the finished lesson for follow-ups. The API key never leaves the server.
 */
export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: { code: "invalid_json", message: "Send a JSON body with an input field." } },
      { status: 400 },
    );
  }

  const parsed = parseLessonRequest(body);
  if (!parsed.ok) {
    return Response.json(
      { error: { code: parsed.code, message: parsed.message } },
      { status: 400 },
    );
  }

  const { input } = parsed;
  const lessonId = randomUUID();
  const sessionId = `ses_${randomUUID().replace(/-/g, "")}`;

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
        material: input.material ?? null,
        scene,
        positioned: sceneOutcome.positioned,
        turns: [turn],
        sessionId,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      try {
        await getLessonRepository().insert(record);
        saved = true;
      } catch (error) {
        console.error(
          "[lessons] could not save lesson:",
          error instanceof Error ? error.name : "unknown",
        );
      }
    }

    send("answer-done", {
      turnIndex: 0,
      followUps: answerOutcome.followUps,
      sections: answerOutcome.sections,
    });
    send("done", {
      lessonId,
      saved,
      diagramFailed: Boolean(diagramError),
    });
  });
}
