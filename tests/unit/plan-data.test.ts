// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseLessonRequest } from "@/lib/lessons/input";
import { computeTopicHash } from "@/lib/lessons/topic-hash";
import { toLessonEvent } from "@/lib/lessons/events";
import { makeValidPlan } from "../fixtures/lesson-plan";

describe("lesson request template option", () => {
  it("accepts an omitted, auto, or explicit template and rejects unknown values", () => {
    expect(parseLessonRequest({ input: "How X works" })).toMatchObject({
      ok: true,
      input: { topic: "How X works", material: null },
    });
    const omitted = parseLessonRequest({ input: "How X works" });
    expect(omitted.ok && omitted.template).toBeUndefined();

    const auto = parseLessonRequest({ input: "How X works", template: "auto" });
    expect(auto.ok).toBe(true);
    if (auto.ok) expect(auto.template).toBeUndefined();

    const tree = parseLessonRequest({ input: "How X works", template: "tree" });
    expect(tree.ok).toBe(true);
    if (tree.ok) expect(tree.template).toBe("tree");

    const bad = parseLessonRequest({ input: "How X works", template: "graph" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.code).toBe("invalid_input");
  });
});

describe("topic hash with explicit templates", () => {
  const input = { topic: "How caches work", material: null };

  it("keeps the default hash stable and separates explicit templates", () => {
    const base = computeTopicHash(input);
    expect(computeTopicHash(input, undefined)).toBe(base);
    const tree = computeTopicHash(input, "tree");
    const loop = computeTopicHash(input, "loop");
    expect(tree).not.toBe(base);
    expect(loop).not.toBe(base);
    expect(tree).not.toBe(loop);
    expect(computeTopicHash({ topic: "  HOW caches   work " }, "tree")).toBe(tree);
  });
});

describe("plan-ready SSE event", () => {
  it("is recognized by the typed event parser", () => {
    const plan = makeValidPlan();
    const event = toLessonEvent("plan-ready", JSON.stringify({ plan }));
    expect(event).toEqual({ event: "plan-ready", data: { plan } });
    expect(toLessonEvent("plan-ready", "{bad")).toBeNull();
  });
});
