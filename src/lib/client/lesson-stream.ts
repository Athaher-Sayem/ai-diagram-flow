import { createSseParser } from "@/lib/http/sse";
import { toLessonEvent, type LessonEvent } from "@/lib/lessons/events";

export class LessonHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "LessonHttpError";
    this.status = status;
  }
}

export async function errorMessageFromResponse(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as { error?: { message?: unknown } };
    if (typeof data?.error?.message === "string" && data.error.message.trim()) {
      return data.error.message;
    }
  } catch {
    // Fall through to a generic status message.
  }
  return `The request failed (HTTP ${response.status}). Please try again.`;
}

/**
 * Reads a POST SSE response using fetch streams (EventSource only supports GET).
 * Calls onEvent for every valid, typed lesson event.
 */
export async function consumeLessonStream(
  response: Response,
  onEvent: (event: LessonEvent) => void,
): Promise<void> {
  if (!response.ok) {
    throw new LessonHttpError(response.status, await errorMessageFromResponse(response));
  }
  if (!response.body) {
    throw new Error("The server returned an empty stream.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const parser = createSseParser((message) => {
    const event = toLessonEvent(message.event, message.data);
    if (event) onEvent(event);
  });

  let finished = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      parser.push(decoder.decode(value, { stream: true }));
    }
    parser.push(decoder.decode());
    parser.flush();
    finished = true;
  } finally {
    if (!finished) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

export async function postLessonStream(
  input: string,
  signal: AbortSignal,
  template?: string,
): Promise<Response> {
  const body: { input: string; template?: string } = { input };
  if (template && template !== "auto") body.template = template;
  return fetch("/api/lessons", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    },
    body: JSON.stringify(body),
    signal,
  });
}

export async function postFollowUpStream(
  lessonId: string,
  question: string,
  signal: AbortSignal,
): Promise<Response> {
  return fetch(`/api/lessons/${encodeURIComponent(lessonId)}/follow-up`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    },
    body: JSON.stringify({ question }),
    signal,
  });
}
