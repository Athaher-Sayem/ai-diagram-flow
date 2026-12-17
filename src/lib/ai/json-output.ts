import { z } from "zod";

export function zodIssueMessages(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.join(".");
    return path ? `${path}: ${issue.message}` : issue.message;
  });
}

/** Parses a JSON object from raw model text, tolerating markdown fences. */
export function parseJsonObject(
  raw: string,
): { ok: true; value: Record<string, unknown> } | { ok: false; error: string } {
  let text = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(text);
  if (fenced) text = fenced[1].trim();

  if (!text.startsWith("{") || !text.endsWith("}")) {
    return {
      ok: false,
      error: "Return a single JSON object with no markdown fences or commentary before or after it.",
    };
  }

  try {
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return { ok: false, error: "The response must be a JSON object, not an array or primitive." };
    }
    return { ok: true, value: value as Record<string, unknown> };
  } catch {
    return { ok: false, error: "The response was not valid JSON. Return one complete JSON object." };
  }
}
