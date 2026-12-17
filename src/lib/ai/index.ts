import { AI_NOT_CONFIGURED_MESSAGE, getAiConfig } from "./config";
import { OpenAICompatibleProvider } from "./openai-compatible";
import { LlmProviderError, type LlmProvider } from "./provider";

/**
 * Server-only provider factory. Reads env at call time so tests and deployments
 * can change provider/model settings without a rebuild.
 */
export function getProvider(
  env: Record<string, string | undefined> = process.env,
): LlmProvider {
  const config = getAiConfig(env);
  if (!config) {
    throw new LlmProviderError("config", AI_NOT_CONFIGURED_MESSAGE);
  }
  return new OpenAICompatibleProvider(config);
}

export * from "./config";
export { OpenAICompatibleProvider } from "./openai-compatible";
export * from "./provider";
