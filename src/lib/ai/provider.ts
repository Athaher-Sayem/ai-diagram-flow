export type LlmRole = "user" | "assistant";

export type LlmMessage = {
  role: LlmRole;
  content: string;
};

export type LlmRequest = {
  system: string;
  messages: LlmMessage[];
  /** Stable session id for this conversation; adapters may forward it if their provider supports sessions. */
  sessionId: string;
  signal?: AbortSignal;
};

/**
 * The single seam between our app and an LLM provider. The animation engine,
 * routes and UI never depend on a provider SDK or response format.
 */
export interface LlmProvider {
  readonly name: string;
  /** Returns the raw text content of the assistant message. */
  generateJson(request: LlmRequest): Promise<string>;
  /** Streams assistant text deltas in order. */
  streamText(request: LlmRequest): AsyncIterable<string>;
}

export type LlmErrorCode =
  | "config"
  | "auth"
  | "invalid_request"
  | "rate_limit"
  | "upstream"
  | "network"
  | "timeout"
  | "aborted";

/** Safe, user-facing provider error. Messages never contain API keys. */
export class LlmProviderError extends Error {
  readonly code: LlmErrorCode;
  readonly status?: number;

  constructor(code: LlmErrorCode, message: string, status?: number) {
    super(message);
    this.name = "LlmProviderError";
    this.code = code;
    this.status = status;
  }
}

export function isTransientProviderError(error: unknown): error is LlmProviderError {
  return (
    error instanceof LlmProviderError &&
    (error.code === "network" ||
      error.code === "timeout" ||
      error.code === "upstream" ||
      error.code === "rate_limit")
  );
}
