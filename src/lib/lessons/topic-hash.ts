import { createHash } from "node:crypto";
import type { LessonInput } from "@/lib/ai/prompts";
import type { Template } from "@/lib/scene/schema";

function normalizeText(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * Stable hash of the normalized lesson input. The same topic (ignoring case
 * and extra whitespace) or the same pasted material maps to the same hash.
 * An explicit template choice is part of the hash; omitted/auto keeps the
 * original v1 payload so existing cached topics still hit.
 */
export function computeTopicHash(input: LessonInput, template?: Template | null): string {
  const normalized: Record<string, unknown> = {
    version: 1,
    topic: normalizeText(input.topic),
    material: input.material ? normalizeText(input.material) : null,
  };
  if (template) normalized.template = template;
  return createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
}
