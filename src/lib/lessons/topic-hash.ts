import { createHash } from "node:crypto";
import type { LessonInput } from "@/lib/ai/prompts";

function normalizeText(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * Stable hash of the normalized lesson input. The same topic (ignoring case
 * and extra whitespace) or the same pasted material maps to the same hash.
 */
export function computeTopicHash(input: LessonInput): string {
  const normalized = {
    version: 1,
    topic: normalizeText(input.topic),
    material: input.material ? normalizeText(input.material) : null,
  };
  return createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
}
