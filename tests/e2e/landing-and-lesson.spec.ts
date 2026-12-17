import { expect, test } from "@playwright/test";
import { TINY_POSITIONED, TINY_SCENE } from "../fixtures/positioned-scene";
import {
  collectErrors,
  emptyHistory,
  openExample,
  planAnswerSections,
  planSections,
  scriptLessonApi,
  sse,
  tinyScenePlan,
  type Chunk,
} from "./helpers";

const CREATED_ID = "11111111-1111-4111-8111-111111111111";
const DERIVED_ID = "22222222-2222-4222-8222-222222222222";

function planFirstChunks(options: { sceneDelay?: number } = {}): Chunk[] {
  const plan = tinyScenePlan();
  const sections = planAnswerSections(plan, "Streamed");
  return [
    { delay: 0, text: sse("meta", { lessonId: CREATED_ID, cached: false }) },
    { delay: 10, text: sse("progress", { stage: "planning", message: "Planning chapters and checkpoints" }) },
    { delay: 20, text: sse("plan-ready", { plan }) },
    { delay: 15, text: sse("answer-plan", { turnIndex: 0, sections: planSections(plan) }) },
    { delay: 20, text: sse("answer-delta", { turnIndex: 0, sectionId: "intro", delta: sections[0].body }) },
    { delay: 20, text: sse("answer-delta", { turnIndex: 0, sectionId: "work", delta: sections[1].body }) },
    { delay: 20, text: sse("answer-delta", { turnIndex: 0, sectionId: "wrap-up", delta: sections[2].body }) },
    {
      delay: options.sceneDelay ?? 450,
      text: sse("scene-ready", { lessonId: CREATED_ID, scene: TINY_SCENE, positioned: TINY_POSITIONED }),
    },
    {
      delay: 20,
      text: sse("answer-done", {
        turnIndex: 0,
        followUps: ["What if two workers run at once?", "How is the retry delay chosen?"],
        sections,
      }),
    },
    {
      delay: 10,
      text: sse("done", { lessonId: CREATED_ID, saved: true, cached: false, diagramFailed: false }),
    },
  ];
}

test.describe("landing page", () => {
  test("renders the daylight editorial hero, template picker and three example covers", async ({ page }) => {
    const errors = collectErrors(page);
    await emptyHistory(page);
    await page.goto("/");

    await expect(page).toHaveTitle("Theater Mode — Visual Learning");
    await expect(
      page.getByRole("heading", { level: 1, name: /See what happens behind the scenes/i }),
    ).toBeVisible();
    await expect(page.getByRole("radiogroup", { name: "Diagram template" })).toBeVisible();
    await expect(page.getByRole("radio", { name: "Auto" })).toHaveAttribute("aria-checked", "true");

    const covers = page.locator(".example-cover-link");
    await expect(covers).toHaveCount(3);
    await expect(
      page.getByRole("link", { name: /Play the example:[\s\S]*Redis caching/i }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Play the example:[\s\S]*WebSocket/i }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Play the example:[\s\S]*How an AI model answers/i }),
    ).toBeVisible();
    // Plates are static SVG — no React Flow on the landing page.
    await expect(page.locator(".diagram-plate svg")).toHaveCount(4);
    await expect(page.getByTestId("stage-flow")).toHaveCount(0);

    const input = page.getByLabel("What should we make clear?");
    await page.getByRole("button", { name: "How DNS resolves a domain name" }).click();
    await expect(input).toHaveValue("How DNS resolves a domain name");
    await page.getByRole("radio", { name: "Tree" }).click();
    await expect(page.getByRole("radio", { name: "Tree" })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByText(/Hierarchies and classifications/i)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("navigates to /new with the topic and an explicit template", async ({ page }) => {
    await emptyHistory(page);
    await scriptLessonApi(page, [{ match: "lesson", chunks: [] }]);
    await page.goto("/");
    await page.getByLabel("What should we make clear?").fill("How trees branch");
    await page.getByRole("radio", { name: "Tree" }).click();
    await page.getByRole("button", { name: /Create lesson/i }).click();
    await expect(page).toHaveURL(/\/new\?topic=How\+trees\+branch&template=tree$/);
  });

  test("/new without a topic shows the inline prompt", async ({ page }) => {
    const errors = collectErrors(page);
    await emptyHistory(page);
    await page.goto("/new");
    await expect(
      page.getByRole("heading", { level: 1, name: "What should we make clear?" }),
    ).toBeVisible();
    await expect(
      page.getByRole("textbox", { name: "What should we make clear?" }),
    ).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test.describe("example lesson read-along", () => {
  test("renders masthead, chapters, figures and checkpoints, and syncs the stage with the rail and scroll", async ({ page }) => {
    const errors = collectErrors(page);
    await emptyHistory(page);
    await page.goto("/examples/redis");

    await expect(
      page.getByRole("heading", { level: 1, name: "How Redis caching works behind the scenes" }),
    ).toBeVisible();
    await expect(page.locator(".masthead-kicker")).toHaveText("Hand-built example · architecture");
    await expect(page.locator(".masthead-meta")).toContainText("6 chapters");
    await expect(page.locator(".masthead-meta")).toContainText("12 steps");
    await expect(page.getByTestId("chapter-article")).toHaveCount(6);
    await expect(page.getByTestId("checkpoint-card")).toHaveCount(6);
    expect(await page.getByTestId("chapter-figure").count()).toBeGreaterThan(0);
    expect(await page.getByTestId("chapter-code-figure").count()).toBeGreaterThan(0);
    await expect(page.getByTestId("chapter-rail").getByRole("link")).toHaveCount(6);

    const flow = page.getByTestId("stage-flow");
    await expect(flow).toBeVisible();
    await expect(flow).toHaveAttribute("data-step", "1");
    await expect(page.locator(".rail-link.is-active")).toContainText(
      "Why Redis needs a URL",
    );

    // Self-check recall card reveals and hides its answer.
    const firstCheckpoint = page.getByTestId("checkpoint-card").first();
    const reveal = firstCheckpoint.getByRole("button", { name: "Reveal answer" });
    await expect(reveal).toHaveAttribute("aria-expanded", "false");
    await reveal.click();
    await expect(firstCheckpoint.getByRole("button", { name: "Hide answer" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await expect(firstCheckpoint).toContainText("The URL only says where Redis lives.");
    await firstCheckpoint.getByRole("button", { name: "Hide answer" }).click();
    await expect(firstCheckpoint.getByRole("button", { name: "Reveal answer" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );

    // Chapter rail click scrolls and scrubs the stage.
    const rail = page.getByTestId("chapter-rail");
    await rail.getByRole("link", { name: /From request to cache key to a miss/ }).click();
    await expect(page.locator(".rail-link.is-active")).toContainText(
      "From request to cache key to a miss",
    );
    await expect(flow).not.toHaveAttribute("data-step", "1");

    // Scrolling the reader into a later chapter syncs the stage while paused.
    const chapter4 = page.locator(".lesson-reader .chapter-article").nth(3);
    await chapter4.evaluate((element) => element.scrollIntoView({ block: "start" }));
    await expect(page.locator(".rail-link.is-active")).toContainText(
      "A miss, a database read, a save, then a response",
      { timeout: 5000 },
    );
    const chapter4Step = await flow.getAttribute("data-step");
    expect(chapter4Step).not.toBe("1");

    // Starting playback does not get interrupted by the scroll-spy; the
    // transport play button changes to Pause.
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Pause", exact: true }).click();
    await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("theater mode is a focus-trapped daylight dialog that restores focus on exit", async ({ page }) => {
    const errors = collectErrors(page);
    await emptyHistory(page);
    await openExample(page, "Redis caching");

    const theaterButton = page.getByRole("button", { name: "Play in theater" });
    await theaterButton.click();
    const overlay = page.getByRole("dialog", { name: "Theater mode" });
    await expect(overlay).toBeVisible();
    await expect(page.getByTestId("stage-flow")).toHaveCount(1);
    await expect(overlay.getByRole("button", { name: "Exit theater mode" })).toBeFocused();
    // Play in theater starts playback.
    await expect(overlay.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
    await expect(overlay.getByRole("heading", { level: 2 })).toBeVisible();
    await expect(overlay.locator(".theater-hint")).toContainText("Drag to pan the stage");

    // Tab stays inside the dialog.
    for (let index = 0; index < 14; index += 1) {
      await page.keyboard.press("Tab");
      const inside = await page.evaluate(() =>
        Boolean(document.activeElement?.closest('[role="dialog"][aria-label="Theater mode"]')),
      );
      expect(inside).toBe(true);
    }

    await page.keyboard.press("Escape");
    await expect(overlay).toHaveCount(0);
    await expect(theaterButton).toBeFocused();
    await expect(page.getByTestId("stage-flow")).toHaveCount(1);
    expect(errors).toEqual([]);
  });
});

test.describe("plan-first creation and follow-ups", () => {
  test("streams outline skeleton and prose before the scene, then mounts the stage and saves", async ({ page }) => {
    const errors = collectErrors(page);
    await emptyHistory(page);
    await scriptLessonApi(page, [{ match: "lesson", chunks: planFirstChunks({ sceneDelay: 600 }) }]);

    await page.goto("/new?topic=Create%20a%20tiny%20queue&template=auto");

    // Outline arrives first: chapter skeleton + checkpoints + progress placeholder.
    await expect(page.getByRole("heading", { name: "Queue the job" })).toBeVisible({
      timeout: 5000,
    });
    await expect(page.getByTestId("stage-placeholder")).toContainText("Outline ready: 3 chapters");
    await expect(page.getByText(/Streamed intro:/)).toBeVisible();
    await expect(page.getByTestId("checkpoint-card")).toHaveCount(3);
    // Prose streams before the stage exists.
    await expect(page.getByTestId("stage-flow")).toHaveCount(0);

    // Stage arrives after the delayed scene-ready chunk.
    const flow = page.getByTestId("stage-flow");
    await expect(flow).toBeVisible({ timeout: 5000 });
    await expect(page.getByTestId("stage-placeholder")).toHaveCount(0);
    await expect(page.getByTestId("chapter-figure").first()).toBeVisible();
    await expect(flow).toHaveAttribute("data-step", "1");
    await expect(page.getByTestId("chapter-rail").getByRole("link")).toHaveCount(3);

    // After done + save the URL becomes the saved lesson and Share appears.
    await expect(page).toHaveURL(new RegExp(`/lessons/${CREATED_ID}$`));
    await expect(page.getByRole("button", { name: "Share", exact: true })).toBeVisible();
    await expect(page.getByLabel("Ask a follow-up question")).toBeVisible();
    await expect(page.getByRole("button", { name: "What if two workers run at once?" })).toBeVisible();

    const calls = await page.evaluate(
      () => (window as unknown as { __apiCalls: Array<{ url: string; body: string }> }).__apiCalls,
    );
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("/api/lessons");
    expect(JSON.parse(calls[0].body)).toEqual({ input: "Create a tiny queue" });
    expect(errors).toEqual([]);
  });

  test("shows a creation error panel that preserves topic and template and retries with edits", async ({ page }) => {
    const errors = collectErrors(page);
    await emptyHistory(page);
    await scriptLessonApi(page, [
      {
        match: "lesson",
        chunks: [
          { delay: 0, text: sse("meta", { lessonId: "err-1", cached: false }) },
          { delay: 20, text: sse("progress", { stage: "planning", message: "Planning chapters and checkpoints" }) },
          {
            delay: 20,
            text: sse("error", {
              scope: "generation",
              code: "rate_limit",
              message: "The AI provider is busy. Please try again shortly.",
              retryable: true,
            }),
          },
          { delay: 0, text: sse("done", { lessonId: "err-1", saved: false }) },
        ],
      },
      { match: "lesson", chunks: planFirstChunks({ sceneDelay: 20 }) },
    ]);

    await page.goto("/new?topic=Broken%20topic&template=loop");
    const errorPanel = page.getByTestId("new-generation-error");
    await expect(errorPanel).toContainText("The AI provider is busy. Please try again shortly.");

    const textarea = page.getByLabel("Topic or study material");
    await expect(textarea).toHaveValue("Broken topic");
    const picker = page.locator(".new-error .template-picker");
    await expect(picker.getByRole("radio", { name: "Loop" })).toHaveAttribute("aria-checked", "true");
    await textarea.fill("Fixed topic");
    await picker.getByRole("radio", { name: "Tree" }).click();
    await page.getByRole("button", { name: "Try again" }).click();

    await expect(page).toHaveURL(/\/new\?topic=Fixed\+topic&template=tree$/);
    await expect(page.getByTestId("stage-flow")).toBeVisible({ timeout: 5000 });
    await expect(page).toHaveURL(new RegExp(`/lessons/${CREATED_ID}$`));
    await expect(page.getByTestId("new-generation-error")).toHaveCount(0);

    const calls = await page.evaluate(
      () => (window as unknown as { __apiCalls: Array<{ url: string; body: string }> }).__apiCalls,
    );
    expect(calls).toHaveLength(2);
    expect(JSON.parse(calls[0].body)).toEqual({ input: "Broken topic", template: "loop" });
    expect(JSON.parse(calls[1].body)).toEqual({ input: "Fixed topic", template: "tree" });
    // The browser logs the mocked SSE 200 stream only; no console errors expected.
    expect(errors).toEqual([]);
  });

  test("a follow-up that adds steps appends a New chapter to the plan and rail", async ({ page }) => {
    const errors = collectErrors(page);
    await emptyHistory(page);
    const plan = tinyScenePlan();
    const boundaryChapter = {
      id: "boundary",
      heading: "Off-by-one boundary",
      takeaway: "The check happens before every pass.",
      stepIds: ["s7"],
      steps: [
        {
          id: "s7",
          title: "Boundary check",
          concept: "The condition runs before each pass and stops once it is false.",
          craft: { visual: null, code: false },
          isFailure: false,
        },
      ],
      checkpoint: {
        question: "When is the condition checked?",
        answer: "Before every pass through the loop body.",
      },
    };
    const extendedPlan = { ...plan, chapters: [...plan.chapters, boundaryChapter] };
    await scriptLessonApi(page, [
      { match: "lesson", chunks: planFirstChunks({ sceneDelay: 20 }) },
      {
        match: "follow-up",
        chunks: [
          { delay: 0, text: sse("meta", { lessonId: CREATED_ID, cached: false }) },
          {
            delay: 20,
            text: sse("progress", {
              stage: "planning",
              message: "Checking whether the diagram needs an update",
            }),
          },
          { delay: 40, text: sse("plan-ready", { plan: extendedPlan }) },
          {
            delay: 30,
            text: sse("answer-plan", { turnIndex: 1, sections: planSections(extendedPlan) }),
          },
          {
            delay: 40,
            text: sse("answer-delta", {
              turnIndex: 1,
              sectionId: "boundary",
              delta: "Boundary prose from the follow-up.",
            }),
          },
          {
            delay: 30,
            text: sse("answer-done", {
              turnIndex: 1,
              followUps: ["What about while loops?"],
              sections: [
                {
                  id: "boundary",
                  heading: "Off-by-one boundary",
                  stepIds: ["s7"],
                  body: "Boundary prose from the follow-up.",
                },
              ],
            }),
          },
          {
            delay: 10,
            text: sse("done", { lessonId: CREATED_ID, saved: true, diagramFailed: false }),
          },
        ],
      },
    ]);

    await page.goto("/new?topic=Create%20a%20tiny%20queue");
    await expect(page.getByTestId("stage-flow")).toBeVisible({ timeout: 5000 });
    await expect(page).toHaveURL(new RegExp(`/lessons/${CREATED_ID}$`));

    const input = page.getByLabel("Ask a follow-up question");
    const send = page.getByRole("button", { name: "Send follow-up question" });
    await input.fill("no");
    await expect(send).toBeDisabled();
    await input.fill("What about the boundary?");
    await send.click();

    await expect(page.locator(".rail-link.is-active")).toBeVisible();
    const turn = page.getByTestId("follow-up-turn");
    await expect(turn).toHaveCount(1);
    await expect(turn.locator(".followup-question")).toHaveText("What about the boundary?");
    await expect(turn.locator(".chapter-article")).toHaveCount(1);
    await expect(turn.locator(".chapter-article")).toContainText("Chapter 4");
    await expect(turn.locator(".chapter-article")).toContainText("New");
    await expect(turn.locator(".chapter-article")).toContainText("Off-by-one boundary");
    await expect(turn.locator(".chapter-article")).toContainText("Boundary prose from the follow-up.");
    await expect(page.getByTestId("chapter-rail").getByRole("link")).toHaveCount(4);
    await expect(page.getByTestId("chapter-rail").getByRole("link").last()).toContainText(
      "Off-by-one boundary",
    );
    await expect(page.getByTestId("chapter-rail").getByRole("link").last()).toContainText("New");
    await expect(page.getByRole("button", { name: "What about while loops?" })).toBeVisible();
    await expect(page.getByTestId("followup-error")).toHaveCount(0);
    await expect(input).toBeEnabled();

    const calls = await page.evaluate(
      () => (window as unknown as { __apiCalls: Array<{ url: string; body: string }> }).__apiCalls,
    );
    expect(calls.map((call) => call.url)).toEqual([
      "/api/lessons",
      `/api/lessons/${CREATED_ID}/follow-up`,
    ]);
    expect(JSON.parse(calls[1].body)).toEqual({ question: "What about the boundary?" });
    expect(errors).toEqual([]);
  });

  test("example follow-up failure can be retried; success derives a saved lesson and URL", async ({ page }) => {
    const errors = collectErrors(page);
    await emptyHistory(page);
    await scriptLessonApi(page, [
      {
        match: "follow-up",
        chunks: [
          { delay: 0, text: sse("meta", { lessonId: "example-redis", cached: false }) },
          {
            delay: 20,
            text: sse("progress", { stage: "answering", message: "Writing the follow-up answer" }),
          },
          {
            delay: 20,
            text: sse("answer-plan", {
              turnIndex: 1,
              sections: [{ id: "connection", heading: "Why Redis needs a URL", stepIds: [] }],
            }),
          },
          {
            delay: 30,
            text: sse("error", {
              scope: "answer",
              code: "rate_limit",
              message: "The follow-up failed. Please try again.",
              retryable: true,
            }),
          },
          { delay: 0, text: sse("done", { lessonId: "example-redis", saved: false }) },
        ],
      },
      {
        match: "follow-up",
        chunks: [
          { delay: 0, text: sse("meta", { lessonId: DERIVED_ID, cached: false }) },
          {
            delay: 20,
            text: sse("progress", { stage: "answering", message: "Answering with the current scene" }),
          },
          {
            delay: 20,
            text: sse("answer-plan", {
              turnIndex: 1,
              sections: [{ id: "connection", heading: "Why Redis needs a URL", stepIds: ["s1"] }],
            }),
          },
          {
            delay: 30,
            text: sse("answer-delta", {
              turnIndex: 1,
              sectionId: "connection",
              delta: "Retried follow-up prose about the URL.",
            }),
          },
          {
            delay: 20,
            text: sse("answer-done", {
              turnIndex: 1,
              followUps: ["What does AUTH protect?"],
              sections: [
                {
                  id: "connection",
                  heading: "Why Redis needs a URL",
                  stepIds: ["s1"],
                  body: "Retried follow-up prose about the URL.",
                },
              ],
            }),
          },
          {
            delay: 10,
            text: sse("done", { lessonId: DERIVED_ID, saved: true, diagramFailed: false }),
          },
        ],
      },
    ]);

    await page.goto("/examples/redis");
    await expect(page.getByTestId("stage-flow")).toBeVisible();
    await page.getByLabel("Ask a follow-up question").fill("Why does Redis need a URL?");
    await page.getByRole("button", { name: "Send follow-up question" }).click();

    const alert = page.getByTestId("followup-error");
    await expect(alert).toContainText("The follow-up failed. Please try again.");
    await expect(page.getByTestId("follow-up-turn")).toHaveCount(0);
    await expect(page).toHaveURL(/\/examples\/redis$/);

    await alert.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByTestId("follow-up-turn")).toHaveCount(1);
    await expect(page.getByText("Retried follow-up prose about the URL.")).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/lessons/${DERIVED_ID}$`));
    await expect(page.locator(".masthead-kicker")).toContainText("Lesson · architecture");
    await expect(page.getByRole("button", { name: "Share", exact: true })).toBeVisible();
    await expect(page.getByTestId("followup-error")).toHaveCount(0);

    const calls = await page.evaluate(
      () => (window as unknown as { __apiCalls: Array<{ url: string; body: string }> }).__apiCalls,
    );
    expect(calls.map((call) => call.url)).toEqual([
      "/api/lessons/example-redis/follow-up",
      "/api/lessons/example-redis/follow-up",
    ]);
    expect(JSON.parse(calls[0].body)).toEqual({ question: "Why does Redis need a URL?" });
    expect(JSON.parse(calls[1].body)).toEqual({ question: "Why does Redis need a URL?" });
    expect(errors).toEqual([]);
  });
});
