import { getOpenCodeConfig } from "./config";
import { OpenCodeGoProvider } from "./opencode";
import { LlmProviderError, type LlmProvider } from "./provider";

/**
 * Server-only provider factory. Reads env at call time so tests and deployments
 * can change configuration without a rebuild.
 */
export function getProvider(
  env: Record<string, string | undefined> = process.env,
): LlmProvider {
  const config = getOpenCodeConfig(env);
  if (!config) {
    throw new LlmProviderError(
      "config",
      "The AI provider is not configured on the server. Add OPENCODE_API_KEY (or OPENCODE_API) to the server environment.",
    );
  }
  return new OpenCodeGoProvider(config);
}

export * from "./config";
export { OpenCodeGoProvider } from "./opencode";
export * from "./provider";
