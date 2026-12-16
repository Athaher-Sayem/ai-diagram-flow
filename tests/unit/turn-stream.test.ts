import { describe, expect, it } from "vitest";
import {
  appendTurnDelta,
  completeTurn,
  removeIncompleteTurn,
  startPendingTurn,
} from "@/lib/client/turn-stream";
import type { LessonTurn } from "@/lib/lessons/types";

const plan = [
  { id: "one", heading: "First", stepIds: ["s1"] },
  { id: "two", heading: "Second", stepIds: ["s2"] },
];

describe("streaming turn helpers", () => {
  it("creates a pending turn with one empty section per plan item", () => {
    const turns = startPendingTurn([], 0, plan, null, "turn-a");
    expect(turns).toEqual([
      {
        id: "turn-a",
        question: null,
        followUps: [],
        sections: [
          { id: "one", heading: "First", stepIds: ["s1"], body: "" },
          { id: "two", heading: "Second", stepIds: ["s2"], body: "" },
        ],
      },
    ]);
  });

  it("appends deltas to the matching section immutably", () => {
    const initial = startPendingTurn([], 0, plan, null, "turn-a");
    const first = appendTurnDelta(initial, 0, "two", "Hello ");
    const second = appendTurnDelta(first, 0, "two", "world.");
    const other = appendTurnDelta(second, 0, "one", "First body.");

    expect(initial[0].sections[1].body).toBe("");
    expect(second[0].sections[1].body).toBe("Hello world.");
    expect(other[0].sections[1].body).toBe("Hello world.");
    expect(other[0].sections[0].body).toBe("First body.");
    expect(other).not.toBe(second);
  });

  it("ignores deltas for unknown sections, missing turns, or empty text", () => {
    const turns = startPendingTurn([], 0, plan, null, "turn-a");
    expect(appendTurnDelta(turns, 0, "missing", "x")).toBe(turns);
    expect(appendTurnDelta(turns, 5, "one", "x")).toBe(turns);
    expect(appendTurnDelta(turns, 0, "one", "")).toBe(turns);
  });

  it("replaces a pending turn with final sections and follow-ups while keeping its question", () => {
    const turns = startPendingTurn([], 0, plan, null, "turn-a");
    const followUp = startPendingTurn(turns, 1, plan, "Why?", "turn-b");
    const finalSections = [
      { id: "two", heading: "Second revised", stepIds: ["s2", "s3"], body: "Final." },
    ];
    const completed = completeTurn(followUp, 1, finalSections, ["Next?"]);

    expect(completed[0]).toBe(followUp[0]);
    expect(completed[1]).toEqual({
      id: "turn-b",
      question: "Why?",
      sections: finalSections,
      followUps: ["Next?"],
    });
  });

  it("removes only a trailing incomplete turn", () => {
    const turns = startPendingTurn([], 0, plan, null, "turn-a");
    const withPending = startPendingTurn(turns, 1, plan, "Why?", "turn-b");
    expect(removeIncompleteTurn(withPending, 1)).toHaveLength(1);
    expect(removeIncompleteTurn(withPending, 0)).toBe(withPending);
    expect(removeIncompleteTurn(withPending, 2)).toBe(withPending);
    expect(removeIncompleteTurn(withPending, -1)).toBe(withPending);
  });

  it("keeps completed turn shape clean", () => {
    const existing = startPendingTurn([], 0, plan, null, "turn-a");
    const completed = completeTurn(existing, 0, [], []);
    expect(completed[0]).toEqual({
      id: "turn-a",
      question: null,
      sections: [],
      followUps: [],
    } as LessonTurn);
  });
});
