export const DEFAULT_OPENCODE_BASE_URL = "https://opencode.ai/inference/go";
export const DEFAULT_OPENCODE_MODEL = "deepseek-v4.1-flash";
export const DEFAULT_OPENCODE_USER_AGENT =
  "theater-mode-learning/1.0 (+https://github.com/Athaher-Sayem/ai-diagram-flow)";

export type OpenCodeConfig = {
  apiKey: string;
  model: string;
  baseUrl: string;
  userAgent: string;
};

function trimmedOr(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim();
  return trimmed ? trimmed : fallback;
}

/**
 * Reads server-only OpenCode Go settings at call time. Accepts OPENCODE_API_KEY
 * first and falls back to the Windows environment variable name OPENCODE_API.
 * The returned object must never be logged or sent to the browser.
 */
export function getOpenCodeConfig(
  env: Record<string, string | undefined> = process.env,
): OpenCodeConfig | null {
  const apiKey = (env.OPENCODE_API_KEY || env.OPENCODE_API || "").trim();
  if (!apiKey) return null;

  return {
    apiKey,
    model: trimmedOr(env.OPENCODE_MODEL, DEFAULT_OPENCODE_MODEL),
    baseUrl: trimmedOr(env.OPENCODE_BASE_URL, DEFAULT_OPENCODE_BASE_URL).replace(/\/+$/, ""),
    userAgent: trimmedOr(env.OPENCODE_USER_AGENT, DEFAULT_OPENCODE_USER_AGENT),
  };
}

export function getChatCompletionsUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/openai/v1/chat/completions`;
}
