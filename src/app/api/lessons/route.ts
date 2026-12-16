import { randomUUID } from "node:crypto";
import { getProvider } from "@/lib/ai";
import { LlmProviderError } from "@/lib/ai/provider";
import { generateValidatedScene } from "@/lib/ai/scene-generator";
import { createSseResponse } from "@/lib/http/sse-response";
import type { LessonEventMap, LessonEventName } from "@/lib/lessons/events";
import { parseLessonRequest } from "@/lib/lessons/input";

export const runtime = "nodejs";
export const maxDuration = 180;

/**
 * POST /api/lessons
 * Body: { input: string } (a topic, or pasted study material).
 * Streams SSE events: meta → progress → scene-ready → done, or an error event.
 * The API key never leaves the server.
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

    const outcome = await generateValidatedScene({
      provider,
      input: parsed.input,
      sessionId,
      signal: request.signal,
      onProgress: (event) => send("progress", event),
    });

    if (outcome.ok) {
      send("scene-ready", {
        lessonId,
        scene: outcome.scene,
        positioned: outcome.positioned,
      });
      send("done", { lessonId, saved: false });
      return;
    }

    if (outcome.reason === "aborted") return;

    if (outcome.reason === "provider") {
      send("error", {
        scope: "generation",
        message: outcome.message,
        code: outcome.code,
        retryable:
          outcome.code === "network" ||
          outcome.code === "timeout" ||
          outcome.code === "upstream" ||
          outcome.code === "rate_limit",
      });
      send("done", { lessonId, saved: false });
      return;
    }

    send("diagram-error", {
      message: `${outcome.message} The diagram was not shown so a broken animation never plays.`,
    });
    send("done", { lessonId, saved: false, diagramFailed: true });
  });
}
