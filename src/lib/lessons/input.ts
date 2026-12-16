import { z } from "zod";
import { splitLessonInput, type LessonInput } from "@/lib/ai/prompts";

export const MAX_INPUT_CHARS = 18_000;

export const lessonRequestSchema = z
  .object({
    input: z
      .string()
      .trim()
      .min(1, "Enter a topic or paste study material first.")
      .max(MAX_INPUT_CHARS, `Paste at most ${MAX_INPUT_CHARS.toLocaleString("en-US")} characters.`),
  })
  .strict();

export type ParsedLessonRequest =
  | { ok: true; input: LessonInput }
  | { ok: false; code: "invalid_input"; message: string };

export function parseLessonRequest(body: unknown): ParsedLessonRequest {
  const parsed = lessonRequestSchema.safeParse(body);
  if (!parsed.success) {
    return {
      ok: false,
      code: "invalid_input",
      message: parsed.error.issues[0]?.message ?? "Enter a topic or paste study material first.",
    };
  }
  try {
    return { ok: true, input: splitLessonInput(parsed.data.input) };
  } catch (error) {
    return {
      ok: false,
      code: "invalid_input",
      message: error instanceof Error ? error.message : "Enter a topic first.",
    };
  }
}
