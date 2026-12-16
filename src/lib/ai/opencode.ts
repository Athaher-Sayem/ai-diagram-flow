import { getChatCompletionsUrl, type OpenCodeConfig } from "./config";
import {
  LlmProviderError,
  type LlmMessage,
  type LlmProvider,
  type LlmRequest,
} from "./provider";

type FetchLike = typeof fetch;

type ChatCompletionResponse = {
  choices?: Array<{
    message?: {
      content?: unknown;
    };
  }>;
};

function mapFetchError(error: unknown, signal?: AbortSignal): LlmProviderError {
  if (error instanceof LlmProviderError) return error;

  const name = (error as { name?: string } | null)?.name;
  if (name === "TimeoutError") {
    return new LlmProviderError(
      "timeout",
      "The AI provider took too long to respond. Please try again.",
    );
  }
  if (name === "AbortError" || signal?.aborted) {
    const reasonName = (signal?.reason as { name?: string } | undefined)?.name;
    if (reasonName === "TimeoutError") {
      return new LlmProviderError(
        "timeout",
        "The AI provider took too long to respond. Please try again.",
      );
    }
    return new LlmProviderError("aborted", "The request was cancelled.");
  }
  return new LlmProviderError(
    "network",
    "Could not reach the AI provider. Check the server's network connection and try again.",
  );
}

async function toProviderError(response: Response): Promise<LlmProviderError> {
  const status = response.status;
  if (status === 401 || status === 403) {
    return new LlmProviderError(
      "auth",
      "The AI provider rejected the server's API key. Check OPENCODE_API_KEY and the Go subscription.",
      status,
    );
  }
  if (status === 429) {
    return new LlmProviderError(
      "rate_limit",
      "The AI provider is busy or its usage limit was reached. Please try again shortly.",
      status,
    );
  }
  if (status === 400 || status === 404 || status === 422) {
    return new LlmProviderError(
      "invalid_request",
      `The AI provider rejected the request (HTTP ${status}). Check OPENCODE_MODEL and the server settings.`,
      status,
    );
  }
  return new LlmProviderError(
    "upstream",
    `The AI provider is unavailable right now (HTTP ${status}). Please try again shortly.`,
    status,
  );
}

function buildMessages(system: string, messages: LlmMessage[]) {
  return [{ role: "system" as const, content: system }, ...messages];
}

/**
 * Calls OpenCode Go through its OpenAI-compatible Chat Completions endpoint.
 * Docs: https://opencode.ai/docs/go (base .../inference/go, Chat Completions
 * at /openai/v1/chat/completions, stable x-opencode-session header).
 */
export class OpenCodeGoProvider implements LlmProvider {
  readonly name = "opencode-go";

  constructor(
    private readonly config: OpenCodeConfig,
    private readonly fetchImpl: FetchLike = fetch,
  ) {}

  private headers(sessionId: string): Record<string, string> {
    return {
      Authorization: `Bearer ${this.config.apiKey}`,
      "Content-Type": "application/json",
      "User-Agent": this.config.userAgent,
      "x-opencode-session": sessionId,
    };
  }

  async generateJson(request: LlmRequest): Promise<string> {
    let response: Response;
    try {
      response = await this.fetchImpl(getChatCompletionsUrl(this.config.baseUrl), {
        method: "POST",
        headers: this.headers(request.sessionId),
        body: JSON.stringify({
          model: this.config.model,
          messages: buildMessages(request.system, request.messages),
          stream: false,
        }),
        signal: request.signal,
      });
    } catch (error) {
      throw mapFetchError(error, request.signal);
    }

    if (!response.ok) throw await toProviderError(response);

    let data: ChatCompletionResponse;
    try {
      data = (await response.json()) as ChatCompletionResponse;
    } catch (error) {
      throw mapFetchError(error, request.signal);
    }

    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      throw new LlmProviderError(
        "upstream",
        "The AI provider returned an empty response. Please try again.",
        response.status,
      );
    }
    return content;
  }

  async *streamText(request: LlmRequest): AsyncIterable<string> {
    let response: Response;
    try {
      response = await this.fetchImpl(getChatCompletionsUrl(this.config.baseUrl), {
        method: "POST",
        headers: this.headers(request.sessionId),
        body: JSON.stringify({
          model: this.config.model,
          messages: buildMessages(request.system, request.messages),
          stream: true,
        }),
        signal: request.signal,
      });
    } catch (error) {
      throw mapFetchError(error, request.signal);
    }

    if (!response.ok) throw await toProviderError(response);
    if (!response.body) {
      throw new LlmProviderError(
        "upstream",
        "The AI provider returned an empty stream.",
        response.status,
      );
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let finished = false;

    const extractDeltas = (rawEvent: string): { done: boolean; deltas: string[] } => {
      const dataLines: string[] = [];
      for (const line of rawEvent.split(/\r?\n/)) {
        if (line.startsWith("data:")) {
          let value = line.slice(5);
          if (value.startsWith(" ")) value = value.slice(1);
          dataLines.push(value);
        }
      }
      const payload = dataLines.join("\n").trim();
      if (!payload) return { done: false, deltas: [] };
      if (payload === "[DONE]") return { done: true, deltas: [] };

      let parsed: {
        choices?: Array<{ delta?: { content?: unknown } }>;
        error?: { message?: unknown };
      };
      try {
        parsed = JSON.parse(payload);
      } catch {
        return { done: false, deltas: [] };
      }

      if (parsed.error) {
        throw new LlmProviderError(
          "upstream",
          "The AI provider reported an error while writing the answer. Please try again.",
        );
      }

      const delta = parsed.choices?.[0]?.delta?.content;
      return {
        done: false,
        deltas: typeof delta === "string" && delta ? [delta] : [],
      };
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let match: RegExpExecArray | null;
        while ((match = /\r?\n\r?\n/.exec(buffer))) {
          const rawEvent = buffer.slice(0, match.index);
          buffer = buffer.slice(match.index + match[0].length);
          const { done: streamDone, deltas } = extractDeltas(rawEvent);
          for (const delta of deltas) yield delta;
          if (streamDone) {
            finished = true;
            break;
          }
        }
        if (finished) break;
      }

      if (!finished) {
        buffer += decoder.decode();
        if (buffer.trim()) {
          const { deltas } = extractDeltas(buffer);
          for (const delta of deltas) yield delta;
        }
      }
    } catch (error) {
      throw mapFetchError(error, request.signal);
    } finally {
      if (finished) {
        await reader.cancel().catch(() => undefined);
      }
      reader.releaseLock();
    }
  }
}
