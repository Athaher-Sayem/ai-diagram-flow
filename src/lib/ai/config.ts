export const DEFAULT_AI_PROVIDER = "openai-compatible";
export const DEFAULT_AI_USER_AGENT =
  "theater-mode-learning/1.0 (+https://github.com/Athaher-Sayem/ai-diagram-flow)";
export const AI_NOT_CONFIGURED_MESSAGE =
  "The AI provider is not configured on the server. Set AI_API_KEY, AI_MODEL, and AI_BASE_URL for an OpenAI-compatible Chat Completions provider.";

export type AiConfig = {
  /** Display name for the configured provider, from AI_PROVIDER (default "openai-compatible"). */
  provider: string;
  apiKey: string;
  model: string;
  /** Normalized AI_BASE_URL with trailing slashes removed. */
  baseUrl: string;
  /** Full Chat Completions endpoint URL derived from AI_BASE_URL. */
  chatCompletionsUrl: string;
  userAgent: string;
};

function trimmedOr(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim();
  return trimmed ? trimmed : fallback;
}

/**
 * Turns AI_BASE_URL into a Chat Completions endpoint. Accepts either a base
 * URL (e.g. https://openrouter.ai/api/v1) or a full .../chat/completions URL.
 */
export function buildChatCompletionsUrl(baseUrl: string): string {
  const normalized = baseUrl.trim().replace(/\/+$/, "");
  if (/\/chat\/completions$/i.test(normalized)) return normalized;
  return `${normalized}/chat/completions`;
}

/**
 * Reads server-only OpenAI-compatible Chat Completions settings at call time.
 * Returns null unless AI_API_KEY, AI_MODEL, and AI_BASE_URL are all set.
 * The returned object must never be logged or sent to the browser.
 */
export function getAiConfig(
  env: Record<string, string | undefined> = process.env,
): AiConfig | null {
  const apiKey = (env.AI_API_KEY ?? "").trim();
  const model = (env.AI_MODEL ?? "").trim();
  const rawBaseUrl = (env.AI_BASE_URL ?? "").trim();
  if (!apiKey || !model || !rawBaseUrl) return null;

  const baseUrl = rawBaseUrl.replace(/\/+$/, "");
  if (!baseUrl) return null;

  return {
    provider: trimmedOr(env.AI_PROVIDER, DEFAULT_AI_PROVIDER),
    apiKey,
    model,
    baseUrl,
    chatCompletionsUrl: buildChatCompletionsUrl(baseUrl),
    userAgent: trimmedOr(env.AI_USER_AGENT, DEFAULT_AI_USER_AGENT),
  };
}
