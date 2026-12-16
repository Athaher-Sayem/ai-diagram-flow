import { encodeSseEvent } from "./sse";

export type SseEmit = (event: string, data: unknown) => void;

export type SseResponseOptions = {
  /** Extra response headers, e.g. Set-Cookie for the anonymous visitor id. */
  headers?: Record<string, string>;
};

/**
 * Creates a one-way Server-Sent Events response. `run` emits named events and
 * resolves when finished; the stream closes afterward. A closed client simply
 * makes later emits a no-op.
 */
export function createSseResponse(
  run: (emit: SseEmit) => Promise<void>,
  options: SseResponseOptions = {},
): Response {
  const encoder = new TextEncoder();
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const emit: SseEmit = (event, data) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(encodeSseEvent(event, data)));
        } catch {
          closed = true;
        }
      };

      const finish = () => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          // The client may have cancelled the stream already.
        }
      };

      void (async () => {
        try {
          await run(emit);
        } catch (error) {
          // Only log the error class/name, never request content or headers.
          console.error(
            "[sse] stream failed:",
            error instanceof Error ? error.name : "unknown",
          );
        } finally {
          finish();
        }
      })();
    },
    cancel() {
      closed = true;
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      ...options.headers,
    },
  });
}
