// @vitest-environment node
import { describe, expect, it } from "vitest";
import { getExampleLessonById, getExampleLessons, getExampleLessonBySlug } from "@/lib/lessons/examples";
import { validateLessonPlan } from "@/lib/lessons/plan";
import { EXAMPLE_PLANS } from "@/lib/lessons/examplePlans";

describe("authored example plans", () => {
  it("align 1:1 with each example's answer sections and scene steps", async () => {
    const examples = await getExampleLessons();
    expect(examples).toHaveLength(3);

    for (const example of examples) {
      const plan = example.lesson.plan;
      expect(plan, example.exampleId).toBeTruthy();
      if (!plan) continue;
      const scene = example.lesson.positioned.scene;
      const initialTurn = example.lesson.turns.find((turn) => turn.question === null)!;
      const sectionIds = initialTurn.sections.map((section) => section.id);

      expect(plan.chapters.map((chapter) => chapter.id), example.exampleId).toEqual(sectionIds);
      expect(plan.template).toBe(scene.template);
      const plannedStepIds = plan.chapters.flatMap((chapter) => chapter.stepIds);
      expect(plannedStepIds, example.exampleId).toEqual(scene.steps.map((step) => step.id));
      for (const chapter of plan.chapters) {
        expect(chapter.checkpoint, `${example.exampleId}:${chapter.id}`).not.toBeNull();
        expect(chapter.heading.length).toBeGreaterThanOrEqual(2);
        expect(chapter.takeaway.length).toBeGreaterThanOrEqual(10);
      }
      // The plan follows the initial rules except the failure rule is only
      // required when the hand-built scene actually includes a failure step.
      const hasFailureStep = plan.chapters.some((chapter) =>
        chapter.steps.some((step) => step.isFailure),
      );
      const result = validateLessonPlan(plan, {
        mode: "initial",
        templateOverride: scene.template,
        requireFailure: hasFailureStep,
      });
      expect(result.ok, JSON.stringify(result.ok ? [] : result.errors)).toBe(true);

      // Headings match the authored answer sections so read-along prose stays linked.
      expect(plan.chapters.map((chapter) => chapter.heading), example.exampleId).toEqual(
        initialTurn.sections.map((section) => section.heading),
      );
    }
  });

  it("has authored checkpoint content for every chapter", () => {
    expect(Object.keys(EXAMPLE_PLANS).sort()).toEqual(["ai-model", "redis", "websocket"]);
    for (const [exampleId, chapters] of Object.entries(EXAMPLE_PLANS)) {
      for (const [chapterId, meta] of Object.entries(chapters)) {
        expect(meta.checkpoint.question.length, `${exampleId}:${chapterId}`).toBeGreaterThanOrEqual(8);
        expect(meta.checkpoint.answer.length, `${exampleId}:${chapterId}`).toBeGreaterThanOrEqual(10);
        expect(meta.takeaway.length, `${exampleId}:${chapterId}`).toBeGreaterThanOrEqual(10);
      }
    }
  });

  it("resolves example lessons by id and by short slug", async () => {
    const redis = await getExampleLessonById("example-redis");
    expect(redis?.lesson.plan?.chapters.length).toBe(6);
    expect(await getExampleLessonBySlug("redis")).toBe(redis);
    expect((await getExampleLessonBySlug("websocket"))?.exampleId).toBe("websocket");
    expect((await getExampleLessonBySlug("ai-model"))?.exampleId).toBe("ai-model");
    expect(await getExampleLessonBySlug("unknown")).toBeNull();
  });
});
