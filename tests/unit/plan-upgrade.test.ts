// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  appendChapterToPlan,
  buildLegacyLessonPlan,
  lessonPlanAnswerSections,
  lessonPlanSchema,
  validateLessonPlan,
} from "@/lib/lessons/plan";
import { buildLessonView } from "@/lib/lessons/view";
import { validateSceneAgainstPlan } from "@/lib/scene/plan-conformance";
import { assessSceneCraft } from "@/lib/scene/craft";
import type { LessonTurn } from "@/lib/lessons/types";
import { TINY_POSITIONED } from "../fixtures/positioned-scene";
import { makeValidScene } from "../fixtures/scenes";
import { makeChapter, makeValidPlan } from "../fixtures/lesson-plan";
import type { Scene } from "@/lib/scene/schema";
import type { PositionedScene } from "@/lib/scene/layout";

const INITIAL_TURN: LessonTurn = {
  id: "turn-initial",
  question: null,
  sections: [
    {
      id: "accept",
      heading: "Accept the job",
      stepIds: ["s1"],
      body: "The API accepts the job and hands it to a worker.",
    },
    {
      id: "work",
      heading: "Worker loads the row",
      stepIds: ["s2"],
      body: "The worker reads the job row from the database.",
    },
    {
      id: "failure",
      heading: "The worker hits an error",
      stepIds: ["s3"],
      body: "A failure is recorded so the job can be retried.",
    },
    {
      id: "wrap-up",
      heading: "Tell the client and retry",
      stepIds: ["s4", "s5", "s6"],
      body: "The API replies quickly and failed jobs are retried.",
    },
  ],
  followUps: ["What happens when a job fails?"],
};

describe("lesson plan schema and validation", () => {
  it("builds a valid legacy plan from a scene and its turn sections", () => {
    const scene = makeValidScene();
    const legacy = buildLegacyLessonPlan({ scene, turns: [INITIAL_TURN] });
    expect(lessonPlanSchema.safeParse(legacy).success).toBe(true);
    expect(legacy.template).toBe("architecture");
    expect(legacy.chapters.map((chapter) => chapter.id)).toEqual([
      "accept",
      "work",
      "failure",
      "wrap-up",
    ]);
    expect(legacy.chapters.map((chapter) => chapter.stepIds)).toEqual([
      ["s1"],
      ["s2"],
      ["s3"],
      ["s4", "s5", "s6"],
    ]);
    expect(legacy.chapters.map((chapter) => chapter.heading)).toEqual([
      "Accept the job",
      "Worker loads the row",
      "The worker hits an error",
      "Tell the client and retry",
    ]);
    expect(legacy.chapters.every((chapter) => chapter.checkpoint === null)).toBe(true);
    expect(legacy.estimatedMinutes).toBeGreaterThanOrEqual(1);
    expect(validateLessonPlan(legacy, { mode: "extension" }).ok).toBe(true);
  });

  it("accepts a valid initial plan and template override match", () => {
    const plan = makeValidPlan();
    expect(validateLessonPlan(plan).ok).toBe(true);
    expect(validateLessonPlan(plan, { templateOverride: "architecture" }).ok).toBe(true);
    const mismatch = validateLessonPlan(plan, { templateOverride: "tree" });
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) expect(mismatch.errors.join(" ")).toMatch(/template/i);
  });

  it("rejects structural and craft violations with readable errors", () => {
    const cases: Array<[string, unknown, RegExp]> = [
      ["extra keys", { ...makeValidPlan(), extra: true }, /unrecognized|extra|invalid/i],
      [
        "duplicate chapter ids",
        makeValidPlan({
          chapters: [
            makeChapter("overview"),
            makeChapter("overview"),
            makeChapter("failure", [{}, { isFailure: true }]),
          ],
        }),
        /duplicate chapter id/i,
      ],
      [
        "duplicate step ids",
        (() => {
          const plan = makeValidPlan();
          const dup = structuredClone(plan);
          dup.chapters[1].steps[0].id = dup.chapters[0].steps[0].id;
          dup.chapters[1].stepIds = dup.chapters[1].steps.map((step) => step.id);
          return dup;
        })(),
        /duplicate step id/i,
      ],
      [
        "stepIds mismatch",
        (() => {
          const plan = makeValidPlan();
          plan.chapters[0].stepIds = ["overview-s2", "overview-s1"];
          return plan;
        })(),
        /stepIds.*steps|order/i,
      ],
      [
        "missing checkpoint",
        (() => {
          const plan = makeValidPlan();
          plan.chapters[0].checkpoint = null;
          return plan;
        })(),
        /checkpoint/i,
      ],
      [
        "too few chapters",
        makeValidPlan({
          chapters: [
            makeChapter("overview", [{ craft: { visual: "kv", code: false } }, { isFailure: true }]),
          ],
        }),
        /3 to 6 chapters|at least 3 chapters/i,
      ],
      [
        "too many chapters",
        makeValidPlan({
          chapters: [
            ...makeValidPlan().chapters,
            makeChapter("extra-1", [
              { craft: { visual: "kv", code: false } },
              { craft: { visual: "kv", code: false } },
            ]),
            makeChapter("extra-2", [
              { craft: { visual: "kv", code: false } },
              { craft: { visual: "kv", code: false } },
            ]),
            makeChapter("extra-3", [
              { craft: { visual: "kv", code: false } },
              { craft: { visual: "kv", code: false } },
            ]),
            makeChapter("extra-4", [
              { craft: { visual: "kv", code: false } },
              { craft: { visual: "kv", code: false } },
            ]),
          ],
        }),
        /chapters/i,
      ],
      [
        "too few steps",
        makeValidPlan({
          chapters: [
            makeChapter("overview", [{ craft: { visual: "kv", code: false } }, {}]),
            makeChapter("flow", [{ craft: { visual: "kv", code: false } }, {}]),
            makeChapter("failure", [{ craft: { visual: "kv", code: false }, isFailure: true }]),
          ],
        }),
        /steps/i,
      ],
      [
        "no failure step",
        makeValidPlan({
          chapters: [
            makeChapter("overview", [{ craft: { visual: "kv", code: false } }, {}]),
            makeChapter("flow", [{ craft: { visual: "kv", code: false } }, {}]),
            makeChapter("failure", [{ craft: { visual: "kv", code: false } }, {}]),
          ],
        }),
        /failure/i,
      ],
      [
        "not enough craft",
        makeValidPlan({
          chapters: [
            makeChapter("overview", [{}, {}]),
            makeChapter("flow", [{}, {}]),
            makeChapter("failure", [{}, { isFailure: true }]),
          ],
        }),
        /visual or code/i,
      ],
    ];

    for (const [label, value, pattern] of cases) {
      const result = validateLessonPlan(value, { mode: "initial" });
      expect(result.ok, label).toBe(false);
      if (!result.ok) expect(result.errors.join(" | "), label).toMatch(pattern);
    }
  });

  it("maps chapters to answer plan sections and appends chapters immutably", () => {
    const plan = makeValidPlan();
    expect(lessonPlanAnswerSections(plan)).toEqual([
      { id: "overview", heading: "Chapter overview", stepIds: ["overview-s1", "overview-s2"] },
      { id: "flow", heading: "Chapter flow", stepIds: ["flow-s1", "flow-s2"] },
      { id: "failure", heading: "Chapter failure", stepIds: ["failure-s1", "failure-s2"] },
    ]);

    const added = makeChapter("boundary", [
      { craft: { visual: "kv", code: false } },
      { craft: { visual: null, code: false } },
    ]);
    const result = appendChapterToPlan(plan, added);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.plan.chapters).toHaveLength(4);
      expect(result.plan.chapters[3].id).toBe("boundary");
      expect(result.plan).not.toBe(plan);
      expect(plan.chapters).toHaveLength(3);
    }

    const collision = appendChapterToPlan(plan, makeChapter("overview"));
    expect(collision.ok).toBe(false);
    if (!collision.ok) expect(collision.errors.join(" ")).toMatch(/already exists/i);

    const stepCollision = appendChapterToPlan(
      plan,
      makeChapter("fresh", [{ id: "flow-s1" }, {}]),
    );
    expect(stepCollision.ok).toBe(false);
  });

  it("enforces total step and chapter capacity when appending", () => {
    const plan = makeValidPlan({
      chapters: [
        makeChapter("c1", Array.from({ length: 5 }, () => ({ craft: { visual: "kv" as const, code: false } }))),
        makeChapter("c2", Array.from({ length: 5 }, () => ({ craft: { visual: "kv" as const, code: false } }))),
        makeChapter("c3", [
          { craft: { visual: "kv", code: false } },
          { craft: { visual: "kv", code: false }, isFailure: true },
        ]),
      ],
    });
    expect(validateLessonPlan(plan).ok).toBe(true);
    const tooManySteps = appendChapterToPlan(plan, makeChapter("extra", [{}, {}, {}]));
    expect(tooManySteps.ok).toBe(false);
    if (!tooManySteps.ok) expect(tooManySteps.errors.join(" ")).toMatch(/14 steps|at most 14/i);

    const atCapacity = appendChapterToPlan(plan, makeChapter("extra", [{}, {}]));
    expect(atCapacity.ok).toBe(true);
  });
});

function sceneWithSteps(): Scene {
  return makeValidScene();
}

describe("scene plan conformance", () => {
  const scene = sceneWithSteps();
  const plan = buildLegacyLessonPlan({ scene, turns: [INITIAL_TURN] });

  it("accepts a conforming scene", () => {
    expect(validateSceneAgainstPlan(scene, plan)).toEqual([]);
  });

  it("reports template, order, title, craft and section mismatches", () => {
    const wrongTemplate = structuredClone(scene);
    wrongTemplate.template = "tree";
    expect(validateSceneAgainstPlan(wrongTemplate, plan).join(" ")).toMatch(/template/i);

    const swapped = structuredClone(scene);
    swapped.steps = [swapped.steps[1], swapped.steps[0], ...swapped.steps.slice(2)];
    expect(validateSceneAgainstPlan(swapped, plan).join(" ")).toMatch(/step order|step ids|order/i);

    const retitled = structuredClone(scene);
    retitled.steps[0].title = "Some other title";
    expect(validateSceneAgainstPlan(retitled, plan).join(" ")).toMatch(/title.*s1|s1.*title/i);

    const noVisual = structuredClone(scene);
    delete noVisual.steps[0].visual;
    expect(validateSceneAgainstPlan(noVisual, plan).join(" ")).toMatch(/visual.*headers|headers.*visual/i);

    const noCode = structuredClone(scene);
    delete noCode.steps[0].code;
    expect(validateSceneAgainstPlan(noCode, plan).join(" ")).toMatch(/code/i);

    const noFailure = structuredClone(scene);
    noFailure.steps[2] = {
      ...noFailure.steps[2],
      failedNodes: undefined,
      failedEdges: undefined,
      packets: [{ edge: "db-worker", label: "write failed", type: "request" }],
    };
    expect(validateSceneAgainstPlan(noFailure, plan).join(" ")).toMatch(/failure/i);

    const wrongSection = structuredClone(scene);
    wrongSection.steps[0].answerSection = "work";
    expect(validateSceneAgainstPlan(wrongSection, plan).join(" ")).toMatch(/answerSection|accept/i);

    const missingStep = structuredClone(scene);
    missingStep.steps = missingStep.steps.slice(0, 5);
    expect(validateSceneAgainstPlan(missingStep, plan).length).toBeGreaterThan(0);
  });
});

describe("scene craft assessment", () => {
  const scene = makeValidScene();
  const plan = buildLegacyLessonPlan({ scene, turns: [INITIAL_TURN] });

  it("passes a well-crafted scene", () => {
    expect(assessSceneCraft(scene, plan)).toEqual([]);
  });

  it("flags duplicate labels, long labels, duplicate titles, short code and static stages", () => {
    const dupNode = structuredClone(scene);
    dupNode.nodes[2].label = dupNode.nodes[0].label.toLowerCase();
    expect(assessSceneCraft(dupNode, plan).join(" ")).toMatch(/duplicate node labels/i);

    const longNode = structuredClone(scene);
    longNode.nodes[0].label = "A very long node label that will not fit on a card";
    expect(assessSceneCraft(longNode, plan).join(" ")).toMatch(/node label.*24|too long/i);

    const dupStep = structuredClone(scene);
    dupStep.steps[1].title = dupStep.steps[0].title;
    expect(assessSceneCraft(dupStep, plan).join(" ")).toMatch(/duplicate step titles/i);

    const shortCode = structuredClone(scene);
    shortCode.steps[0].code!.source = "x=1";
    expect(assessSceneCraft(shortCode, plan).join(" ")).toMatch(/code snippet/i);

    const staticScene = structuredClone(scene);
    for (const step of staticScene.steps) {
      step.activeNodes = ["api"];
      delete step.failedNodes;
      delete step.failedEdges;
      if (step.packets) step.packets = step.packets.map((p) => ({ ...p, type: "request" }));
    }
    staticScene.edges = [
      { id: "api-worker", from: "api", to: "api", label: "loop" },
      { id: "worker-api", from: "api", to: "api", label: "other" },
      { id: "worker-db", from: "api", to: "api", label: "third" },
      { id: "db-worker", from: "api", to: "api", label: "fourth" },
    ];
    // Static activeNodes check looks only at activeNodes/failure signals.
    expect(assessSceneCraft(staticScene, plan).join(" ")).toMatch(/same blocks|static|movement/i);
  });
});

describe("lesson view model", () => {
  const scene = makeValidScene();
  const plan = buildLegacyLessonPlan({ scene, turns: [INITIAL_TURN] });
  const positioned = { ...TINY_POSITIONED, scene } as unknown as PositionedScene;

  it("maps chapters, prose sections, anchors and follow-up views", () => {
    const followUpTurn: LessonTurn = {
      id: "turn-2",
      question: "Why retry with backoff?",
      sections: [
        {
          id: "wrap-up",
          heading: "Retry with backoff",
          stepIds: ["s5"],
          body: "Waiting longer each time avoids hammering a failing service.",
        },
      ],
      followUps: [],
    };
    const view = buildLessonView({
      positioned,
      plan,
      turns: [INITIAL_TURN, followUpTurn],
    });
    expect(view.chapters).toHaveLength(4);
    expect(view.chapters.map((chapter) => chapter.index)).toEqual([1, 2, 3, 4]);
    expect(view.chapters[0].section?.id).toBe("accept");
    expect(view.chapters[3].anchorStepIndex).toBe(3);
    expect(view.chapters[3].checkpoint).toBeNull();
    expect(view.stepIndexOf("s5")).toBe(4);
    expect(view.stepIndexOf("missing")).toBeNull();
    expect(view.chapterForId("work")?.anchorStepIndex).toBe(1);
    expect(view.followUps).toHaveLength(1);
    expect(view.followUps[0].question).toBe("Why retry with backoff?");
    expect(view.followUps[0].sections[0].chapterId).toBe("wrap-up");
    expect(view.followUps[0].sections[0].stepIndex).toBe(4);
    expect(view.followUps[0].chapterIdsAdded).toEqual([]);
  });

  it("recognizes a follow-up-added chapter and anchors it to the appended step", () => {
    const extendedScene = structuredClone(scene);
    extendedScene.steps.push({
      ...extendedScene.steps[5],
      id: "s7",
      title: "Extra follow-up step",
      answerSection: "deep-dive",
    });
    const extendedPositioned = { ...TINY_POSITIONED, scene: extendedScene } as unknown as PositionedScene;
    const addedChapter = makeChapter("deep-dive", [{ id: "s7", title: "Extra follow-up step" }]);
    const extendedPlan = {
      ...plan,
      chapters: [...plan.chapters, { ...addedChapter, stepIds: ["s7"] }],
    };
    const followUpTurn: LessonTurn = {
      id: "turn-2",
      question: "What about a deep dive?",
      sections: [
        { id: "accept", heading: "Accept", stepIds: ["s1"], body: "Extra note." },
        { id: "deep-dive", heading: addedChapter.heading, stepIds: ["s7"], body: "New chapter body." },
      ],
      followUps: [],
    };
    const view = buildLessonView({
      positioned: extendedPositioned,
      plan: extendedPlan,
      turns: [INITIAL_TURN, followUpTurn],
    });
    expect(view.chapters).toHaveLength(5);
    const deepDive = view.chapters[4];
    expect(deepDive.id).toBe("deep-dive");
    expect(deepDive.addedByTurn).toBe(true);
    expect(deepDive.turnIndex).toBe(1);
    expect(deepDive.section?.body).toBe("New chapter body.");
    expect(deepDive.anchorStepIndex).toBe(6);
    expect(view.followUps).toHaveLength(1);
    expect(view.followUps[0].chapterIdsAdded).toEqual(["deep-dive"]);
    expect(view.followUps[0].sections.map((section) => section.chapterId)).toEqual(["accept", "deep-dive"]);
  });

  it("uses the legacy plan when plan is missing and handles plan-only streaming states", () => {
    const legacy = buildLessonView({ positioned, plan: null, turns: [INITIAL_TURN] });
    expect(legacy.chapters.map((chapter) => chapter.id)).toEqual(["accept", "work", "failure", "wrap-up"]);
    expect(legacy.chapters[0].section?.id).toBe("accept");

    const planOnly = buildLessonView({
      positioned: null,
      plan: makeValidPlan(),
      turns: [
        {
          id: "pending",
          question: null,
          sections: [
            { id: "overview", heading: "Chapter overview", stepIds: ["overview-s1", "overview-s2"], body: "" },
          ],
          followUps: [],
        },
      ],
    });
    expect(planOnly.chapters).toHaveLength(3);
    expect(planOnly.chapters[0].section?.body).toBe("");
    expect(planOnly.chapters[0].anchorStepIndex).toBeNull();
    expect(planOnly.chapters[2].checkpoint?.question).toContain("failure");
    expect(planOnly.followUps).toEqual([]);
  });
});
