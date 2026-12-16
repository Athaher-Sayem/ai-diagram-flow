import { describe, expect, it } from "vitest";
import {
  createSectionStreamParser,
  type SectionDelta,
} from "@/lib/ai/answer-parser";

function run(chunks: string[], planIds: string[]) {
  const parser = createSectionStreamParser(planIds);
  const deltas: SectionDelta[] = [];
  for (const chunk of chunks) deltas.push(...parser.push(chunk));
  deltas.push(...parser.finish());
  return { deltas, parser };
}

function collectText(deltas: SectionDelta[], id: string): string {
  return deltas
    .filter((item) => item.sectionId === id)
    .map((item) => item.delta)
    .join("");
}

describe("section marker stream parser", () => {
  it("splits sections and emits text incrementally", () => {
    const { deltas, parser } = run(
      [
        "[[SECTION:one]]\nFirst section. ",
        "More **bold** text.\n",
        "[[SECTION:two]]\nSecond section.",
        "\n[[FOLLOWUPS]]\n- What happens on failure?\n- Why does it matter?\n",
      ],
      ["one", "two"],
    );

    expect(collectText(deltas, "one")).toBe("\nFirst section. More **bold** text.\n");
    expect(collectText(deltas, "two")).toBe("\nSecond section.\n");
    expect(parser.getFollowUps()).toEqual([
      "What happens on failure?",
      "Why does it matter?",
    ]);
  });

  it("handles markers split across many chunks", () => {
    const { deltas, parser } = run(
      ["[[SEC", "TION:fi", "rst]]Hello ", "world[[SECT", "ION:second]]", "Second", "[[FOLLOW", "UPS]]\n- A good question here?"],
      ["first", "second"],
    );

    expect(collectText(deltas, "first")).toBe("Hello world");
    expect(collectText(deltas, "second")).toBe("Second");
    expect(parser.getFollowUps()).toEqual(["A good question here?"]);
  });

  it("keeps ordinary brackets and incomplete marker lookalikes inside a section", () => {
    const { deltas } = run(
      [
        "[[SECTION:one]]Values: [1, 2, 3] and ",
        "array starts with [",
        "0] then text. ",
        "Look at [[NOT-A-MARKER]] and [link](https://example.test).",
      ],
      ["one"],
    );
    expect(collectText(deltas, "one")).toBe(
      "Values: [1, 2, 3] and array starts with [0] then text. Look at [[NOT-A-MARKER]] and [link](https://example.test).",
    );
  });

  it("prepends any preamble before the first known section marker to that section", () => {
    const { deltas } = run(
      ["A short intro before markers.\n[[SECTION:one]]Body.", "[[SECTION:two]]More."],
      ["one", "two"],
    );
    expect(collectText(deltas, "one")).toContain("A short intro before markers.");
    expect(collectText(deltas, "one")).toContain("Body.");
    expect(collectText(deltas, "two")).toBe("More.");
  });

  it("drops text after an unknown section marker until the next known marker", () => {
    const { deltas } = run(
      [
        "[[SECTION:one]]Kept one.",
        "[[SECTION:made-up]]Dropped text.",
        "[[SECTION:two]]Kept two.",
      ],
      ["one", "two"],
    );
    expect(collectText(deltas, "one")).toBe("Kept one.");
    expect(collectText(deltas, "two")).toBe("Kept two.");
    expect(deltas.every((item) => item.sectionId === "one" || item.sectionId === "two")).toBe(true);
    expect(deltas.map((item) => item.delta).join("")).not.toContain("Dropped text.");
  });

  it("does not emit anything after FOLLOWUPS as a section", () => {
    const { deltas, parser } = run(
      ["[[SECTION:one]]Body.\n[[FOLLOWUPS]]\n- First follow-up question?\n1. Second follow-up question?\n* Third one here?"],
      ["one"],
    );
    expect(collectText(deltas, "one").trim()).toBe("Body.");
    expect(parser.getFollowUps()).toEqual([
      "First follow-up question?",
      "Second follow-up question?",
      "Third one here?",
    ]);
  });

  it("falls back to the first section when the model emits no markers at all", () => {
    const { deltas, parser } = run(["A plain answer with no section markers."], ["one", "two"]);
    expect(collectText(deltas, "one")).toBe("A plain answer with no section markers.");
    expect(collectText(deltas, "two")).toBe("");
    expect(parser.getFollowUps()).toEqual([]);
  });

  it("flushes trailing text at finish and caps follow-ups at four", () => {
    const { deltas, parser } = run(
      [
        "[[SECTION:one]]Complete body",
        "[[FOLLOWUPS]]\n- Question one?\n- Question two?\n- Question three?\n- Question four?\n- Question five?\n```not a question```\nshort",
      ],
      ["one"],
    );
    expect(collectText(deltas, "one")).toBe("Complete body");
    expect(parser.getFollowUps()).toEqual([
      "Question one?",
      "Question two?",
      "Question three?",
      "Question four?",
    ]);
  });

  it("ignores empty chunks safely", () => {
    const parser = createSectionStreamParser(["one"]);
    expect(parser.push("")).toEqual([]);
    expect(parser.push("[[SECTION:one]]x")).toEqual([{ sectionId: "one", delta: "x" }]);
    expect(parser.finish()).toEqual([]);
  });
});
