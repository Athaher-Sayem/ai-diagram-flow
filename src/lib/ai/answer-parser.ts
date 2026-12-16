export type SectionDelta = {
  sectionId: string;
  delta: string;
};

export type SectionStreamParser = {
  push: (chunk: string) => SectionDelta[];
  finish: () => SectionDelta[];
  getFollowUps: () => string[];
};

const SECTION_PREFIX = "[[SECTION:";
const FOLLOWUPS_MARKER = "[[FOLLOWUPS]]";
const MARKER_PATTERN = /\[\[SECTION:([a-z0-9-]+)\]\]|\[\[FOLLOWUPS\]\]/;
const MAX_FOLLOW_UPS = 4;

type ParserState = "pre" | "section" | "discard" | "followups";

/** Finds the start of a suffix that might be the beginning of a split marker. */
function trailingMarkerStart(buffer: string): number {
  const candidates: number[] = [];

  const markerPrefixLen = Math.min(buffer.length, FOLLOWUPS_MARKER.length - 1);
  for (let length = markerPrefixLen; length >= 1; length -= 1) {
    const suffix = buffer.slice(buffer.length - length);
    if (FOLLOWUPS_MARKER.startsWith(suffix)) {
      candidates.push(buffer.length - length);
      break;
    }
  }

  const sectionPrefixLen = Math.min(buffer.length, SECTION_PREFIX.length);
  for (let length = sectionPrefixLen; length >= 1; length -= 1) {
    const suffix = buffer.slice(buffer.length - length);
    if (SECTION_PREFIX.startsWith(suffix)) {
      candidates.push(buffer.length - length);
      break;
    }
  }

  // A section marker may be cut off before the final bracket, e.g. "[[SECTION:work]".
  const partialId = /\[\[SECTION:[a-z0-9-]*\]?$/.exec(buffer);
  if (partialId) candidates.push(partialId.index);

  return candidates.length > 0 ? Math.min(...candidates) : -1;
}

function cleanFollowUpLine(line: string): string {
  return line
    .replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "")
    .replace(/^["“](.*)["”]$/, "$1")
    .trim();
}

function parseFollowUps(raw: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const line of raw.split(/\r?\n/)) {
    const cleaned = cleanFollowUpLine(line);
    if (cleaned.length < 6 || cleaned.length > 200) continue;
    if (cleaned.startsWith("```") || cleaned.startsWith("[[")) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned.slice(0, 180));
    if (result.length >= MAX_FOLLOW_UPS) break;
  }
  return result;
}

/**
 * Incrementally splits a streamed written answer into sections using
 * [[SECTION:id]] markers, then collects optional [[FOLLOWUPS]] suggestions.
 * Markers can be split across network chunks; unknown section ids are dropped
 * until the next known marker so stray model text never leaks into a section.
 */
export function createSectionStreamParser(planIds: string[]): SectionStreamParser {
  const known = new Set(planIds);
  const firstId = planIds[0] ?? null;

  let buffer = "";
  let state: ParserState = "pre";
  let current: string | null = null;
  let followUpsRaw = "";

  function process(events: SectionDelta[], final: boolean): void {
    while (true) {
      if (state === "followups") {
        if (buffer) {
          followUpsRaw += buffer;
          buffer = "";
        }
        return;
      }

      const match = MARKER_PATTERN.exec(buffer);
      if (match) {
        const before = buffer.slice(0, match.index);
        buffer = buffer.slice(match.index + match[0].length);

        if (before) {
          if (state === "section" && current) {
            events.push({ sectionId: current, delta: before });
          } else if (state === "pre" && match[1] && known.has(match[1])) {
            if (before.trim()) {
              events.push({ sectionId: match[1], delta: before.trimStart() });
            }
          }
        }

        if (match[0] === FOLLOWUPS_MARKER) {
          state = "followups";
          current = null;
          continue;
        }

        const id = match[1];
        if (id && known.has(id)) {
          state = "section";
          current = id;
        } else {
          state = "discard";
          current = null;
        }
        continue;
      }

      if (final) {
        if (state === "pre") {
          if (firstId && buffer.trim()) {
            events.push({ sectionId: firstId, delta: buffer.trimStart() });
          }
        } else if (state === "section" && current && buffer) {
          events.push({ sectionId: current, delta: buffer });
        }
        buffer = "";
        return;
      }

      if (state === "pre" || state === "discard") {
        // Hold prelude text until the first marker appears (or finish()).
        return;
      }

      if (state === "section" && current) {
        const partial = trailingMarkerStart(buffer);
        const safeEnd = partial === -1 ? buffer.length : partial;
        if (safeEnd > 0) {
          events.push({ sectionId: current, delta: buffer.slice(0, safeEnd) });
          buffer = buffer.slice(safeEnd);
        }
        return;
      }
    }
  }

  return {
    push(chunk: string): SectionDelta[] {
      if (!chunk) return [];
      buffer += chunk;
      const events: SectionDelta[] = [];
      process(events, false);
      return events;
    },
    finish(): SectionDelta[] {
      const events: SectionDelta[] = [];
      process(events, true);
      return events;
    },
    getFollowUps(): string[] {
      return parseFollowUps(followUpsRaw);
    },
  };
}
