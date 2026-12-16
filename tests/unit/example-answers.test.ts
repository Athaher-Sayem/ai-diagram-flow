// @vitest-environment node
import { describe, expect, it } from "vitest";
import { stepIndexForSection } from "@/lib/answers/plan";
import { EXAMPLE_TOPICS, type ExampleId } from "@/lib/exampleTopics";
import { EXAMPLE_TURNS } from "@/lib/lessons/exampleAnswers";
import { getExampleLessonById, getExampleLessons } from "@/lib/lessons/examples";
import { aiModelScene } from "@/lib/scene/storyboards/ai-model";
import { redisScene } from "@/lib/scene/storyboards/redis";
import { websocketScene } from "@/lib/scene/storyboards/websocket";

const scenes: Record<ExampleId, typeof redisScene | typeof websocketScene | typeof aiModelScene> = {
  redis: redisScene,
  websocket: websocketScene,
  "ai-model": aiModelScene,
};

describe("hand-written example answers", () => {
  it.each(EXAMPLE_TOPICS.map((topic) => topic.id))(
    "mirrors the scene steps for the %s example",
    (exampleId) => {
      const scene = scenes[exampleId];
      const turns = EXAMPLE_TURNS[exampleId];
      expect(turns).toHaveLength(1);
      const turn = turns[0];
      expect(turn.question).toBeNull();
      expect(turn.followUps).toHaveLength(3);

      // Every step slug becomes a section and every step is covered once.
      const planSlugs = [...new Set(scene.steps.map((step) => step.answerSection))];
      expect(turn.sections.map((section) => section.id)).toEqual(planSlugs);
      const coveredSteps = new Set<string>();
      for (const section of turn.sections) {
        expect(section.heading.length).toBeGreaterThan(8);
        expect(section.body.trim().length).toBeGreaterThan(80);
        expect(section.body.trimStart().startsWith("#")).toBe(false);
        expect(section.stepIds.length).toBeGreaterThan(0);
        for (const stepId of section.stepIds) {
          expect(scene.steps.some((step) => step.id === stepId)).toBe(true);
          expect(coveredSteps.has(stepId)).toBe(false);
          coveredSteps.add(stepId);
        }
        // The heading jump maps to a real step index.
        const index = stepIndexForSection(section, scene);
        expect(index).not.toBeNull();
        expect(index!).toBeGreaterThanOrEqual(0);
      }
      expect(coveredSteps.size).toBe(scene.steps.length);
      // Code examples appear in the coding-related examples; the AI example uses tables and prose.
      if (exampleId === "ai-model") {
        expect(turn.sections.some((section) => section.body.includes("|"))).toBe(true);
      } else {
        expect(turn.sections.some((section) => section.body.includes("```"))).toBe(true);
      }
      expect(turn.sections.every((section) => !section.body.includes("<script"))).toBe(true);
    },
  );

  it("attaches the saved turns to the example lessons served to the page", async () => {
    const examples = await getExampleLessons();
    expect(examples).toHaveLength(3);
    for (const example of examples) {
      expect(example.lesson.turns.length).toBeGreaterThan(0);
      expect(example.lesson.turns[0].sections.length).toBeGreaterThanOrEqual(3);
      expect(example.lesson.isExample).toBe(true);
      expect(example.lesson.saved).toBe(false);
    }
    const redisExample = await getExampleLessonById("example-redis");
    expect(redisExample?.lesson.turns[0].sections.map((section) => section.id)).toContain(
      "failure-fallback",
    );
    expect(await getExampleLessonById("example-missing")).toBeNull();
  });
});
