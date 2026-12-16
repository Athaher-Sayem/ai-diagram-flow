import { expect, test, type Page } from "@playwright/test";
import { TINY_POSITIONED, TINY_SCENE } from "../fixtures/positioned-scene";

type Chunk = { delay: number; text: string };
type ApiScript = { match: "lesson" | "follow-up"; chunks: Chunk[] };

const TINY_PLAN = [
  { id: "intro", heading: "Queue the job", stepIds: ["s1", "s2"] },
  { id: "work", heading: "Check progress", stepIds: ["s3", "s4"] },
  { id: "wrap-up", heading: "Retry safely", stepIds: ["s5", "s6"] },
];

const TINY_REVISED_SCENE = {
  ...TINY_SCENE,
  steps: [
    ...TINY_SCENE.steps,
    {
      id: "s7",
      title: "Retry later",
      narration: "A failed job waits briefly and then returns to the queue for another try.",
      why: "A short delay lets a temporary problem clear before retrying.",
      activeNodes: ["api", "worker"],
      answerSection: "retry",
    },
  ],
};

const TINY_REVISED_POSITIONED = {
  ...TINY_POSITIONED,
  scene: TINY_REVISED_SCENE,
};

const REVISED_PLAN = [
  ...TINY_PLAN,
  { id: "retry", heading: "Retry later", stepIds: ["s7"] },
];

const INITIAL_ANSWER_SECTIONS = [
  {
    id: "intro",
    heading: "Queue the job",
    stepIds: ["s1", "s2"],
    body: "The API accepts a job and hands it to a worker, so the reply stays fast.",
  },
  {
    id: "work",
    heading: "Check progress",
    stepIds: ["s3", "s4"],
    body: "The page can poll the worker for progress without blocking.",
  },
  {
    id: "wrap-up",
    heading: "Retry safely",
    stepIds: ["s5", "s6"],
    body: "A failed job waits briefly and is then retried safely.",
  },
];

const FOLLOWUP_SECTIONS = [
  {
    id: "retry",
    heading: "Retry later",
    stepIds: ["s7"],
    body: "A delayed retry waits before trying again, so a brief outage can clear.",
  },
];

function sse(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

function chunked(text: string, size = 58): string[] {
  const chunks: string[] = [];
  for (let index = 0; index < text.length; index += size) chunks.push(text.slice(index, index + size));
  return chunks;
}

function lessonSuccessChunks(lessonId: string): Chunk[] {
  return [
    { delay: 0, text: sse("meta", { lessonId, cached: false }) },
    { delay: 20, text: sse("progress", { stage: "planning", message: "Planning the explanation" }) },
    { delay: 30, text: sse("progress", { stage: "building", message: "Building the scene", attempt: 1 }) },
    { delay: 30, text: sse("progress", { stage: "checking", message: "Scene passed validation", attempt: 1 }) },
    { delay: 30, text: sse("progress", { stage: "laying-out", message: "Setting the stage", attempt: 1 }) },
    { delay: 60, text: sse("scene-ready", { lessonId, scene: TINY_SCENE, positioned: TINY_POSITIONED }) },
    { delay: 40, text: sse("progress", { stage: "answering", message: "Writing the written answer" }) },
    { delay: 40, text: sse("answer-plan", { turnIndex: 0, sections: TINY_PLAN }) },
    ...INITIAL_ANSWER_SECTIONS.flatMap((section) =>
      chunked(section.body).map((delta, chunkIndex) => ({
        delay: chunkIndex === 0 ? 80 : 40,
        text: sse("answer-delta", {
          turnIndex: 0,
          sectionId: section.id,
          delta,
        }),
      })),
    ),
    {
      delay: 30,
      text: sse("answer-done", {
        turnIndex: 0,
        followUps: ["What happens when a job fails?", "How does polling work?"],
        sections: INITIAL_ANSWER_SECTIONS,
      }),
    },
    { delay: 20, text: sse("done", { lessonId, saved: true, diagramFailed: false }) },
  ];
}

async function scriptApi(page: Page, scripts: ApiScript[]) {
  await page.addInitScript(
    ({ scripted }) => {
      const state = { calls: [] as Array<{ url: string; body: string }>, counts: {} as Record<string, number> };
      (window as unknown as { __apiCalls: typeof state.calls }).__apiCalls = state.calls;
      const realFetch = window.fetch.bind(window);
      window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (!url.includes("/api/lessons")) return realFetch(input, init);
        const kind = url.includes("/follow-up") ? "follow-up" : "lesson";
        const index = state.counts[kind] ?? 0;
        state.counts[kind] = index + 1;
        state.calls.push({ url, body: typeof init?.body === "string" ? init.body : "" });
        const candidates = scripted.filter((script) => script.match === kind);
        const script = candidates[Math.min(index, candidates.length - 1)];
        const encoder = new TextEncoder();
        const stream = new ReadableStream<Uint8Array>({
          async start(controller) {
            for (const chunk of script.chunks) {
              if (chunk.delay > 0) await new Promise((resolve) => setTimeout(resolve, chunk.delay));
              controller.enqueue(encoder.encode(chunk.text));
            }
            controller.close();
          },
        });
        return new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } });
      };
    },
    { scripted: scripts },
  );
}

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  return errors;
}

async function pauseIfPlaying(page: Page) {
  const pause = page.getByRole("button", { name: "Pause", exact: true });
  if (await pause.isVisible().catch(() => false)) await pause.click();
}

async function openExample(page: Page, name: string) {
  await page.goto("/");
  await page.getByRole("button", { name: new RegExp(`Play the example:[\\s\\S]*${name}`, "i") }).click();
  await expect(page.getByTestId("stage-flow")).toBeVisible();
  await pauseIfPlaying(page);
}

test.describe("written answer, step sync and follow-ups", () => {
  test("example answers render markdown, jump the stage from headings, and highlight the active section", async ({ page }) => {
    const errors = collectErrors(page);
    await openExample(page, "Redis caching");

    // Markdown code block and the complete answer are present.
    await expect(page.locator("#answer-title")).toHaveText("How Redis caching works behind the scenes");
    await expect(page.locator("#answer-title")).toBeVisible();
    await expect(
      page.locator(".md-code-card").filter({ hasText: "const cached = await redis.get(key);" }).first(),
    ).toBeVisible();
    await expect(page.locator(".answer-turn-initial .answer-block")).toHaveCount(6);
    await expect(page.getByRole("button", { name: "How would you choose a good expiry time?" })).toBeVisible();

    // Clicking a heading jumps the stage to the matching step and marks the section active.
    const answerMain = page.locator(".answer-main");
    await answerMain
      .getByRole("button", { name: /The second request is a cache hit/ })
      .click();
    const flow = page.getByTestId("stage-flow");
    await expect(flow).toHaveAttribute("data-step", "11");
    await expect(flow).toHaveAttribute("data-phase", "hold");
    await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
    await expect(page.locator('.answer-block[data-section-id="cache-hit"]')).toHaveClass(/is-active/);
    await expect(
      answerMain.getByRole("button", { name: /The second request is a cache hit/ }),
    ).toContainText("On stage now");
    await expect(
      page.locator(".answer-toc a", { hasText: "The second request is a cache hit" }),
    ).toHaveAttribute("aria-current", "true");

    // Scrubbing to another step updates the highlighted section without clicking the answer.
    const slider = page.locator(".ts-range");
    await slider.focus();
    await slider.press("Home");
    for (let index = 0; index < 3; index += 1) await slider.press("ArrowRight");
    await expect(flow).toHaveAttribute("data-step", "4");
    await expect(page.locator('.answer-block[data-section-id="middleware"]')).toHaveClass(/is-active/);
    await expect(page.locator('.answer-block[data-section-id="cache-hit"]')).not.toHaveClass(/is-active/);
    await expect(
      answerMain.getByRole("button", { name: /Middleware runs before the route handler/ }),
    ).toContainText("On stage now");

    // The table of contents link also moves both the stage and the scroll position.
    await page.locator(".answer-toc a", { hasText: "From request to cache key to a miss" }).click();
    await expect(flow).toHaveAttribute("data-step", "5");
    await expect(page.locator('.answer-block[data-section-id="request"]')).toHaveClass(/is-active/);

    expect(errors).toEqual([]);
  });

  test("generated answers stream into the panel, link to steps, and follow-ups can add a new step", async ({ page }) => {
    const errors = collectErrors(page);
    const lessonId = "lesson-ui-1";

    await scriptApi(page, [
      { match: "lesson", chunks: lessonSuccessChunks(lessonId) },
      {
        match: "follow-up",
        chunks: [
          { delay: 0, text: sse("meta", { lessonId, cached: false }) },
          { delay: 20, text: sse("progress", { stage: "planning", message: "Planning the update" }) },
          { delay: 250, text: sse("progress", { stage: "building", message: "Updating the scene", attempt: 1 }) },
          { delay: 250, text: sse("progress", { stage: "checking", message: "Updated scene passed validation", attempt: 1 }) },
          { delay: 80, text: sse("progress", { stage: "laying-out", message: "Setting the stage", attempt: 1 }) },
          {
            delay: 150,
            text: sse("scene-ready", {
              lessonId,
              scene: TINY_REVISED_SCENE,
              positioned: TINY_REVISED_POSITIONED,
            }),
          },
          { delay: 80, text: sse("progress", { stage: "answering", message: "Writing the follow-up answer" }) },
          { delay: 80, text: sse("answer-plan", { turnIndex: 1, sections: REVISED_PLAN }) },
          ...chunked(FOLLOWUP_SECTIONS[0].body, 44).map((delta, index) => ({
            delay: index === 0 ? 90 : 50,
            text: sse("answer-delta", {
              turnIndex: 1,
              sectionId: "retry",
              delta,
            }),
          })),
          {
            delay: 60,
            text: sse("answer-done", {
              turnIndex: 1,
              followUps: ["How many retries should be allowed?", "What delay should be used?"],
              sections: FOLLOWUP_SECTIONS,
            }),
          },
          { delay: 20, text: sse("done", { lessonId, saved: true, diagramFailed: false }) },
        ],
      },
    ]);

    await page.goto("/");
    await page.getByRole("textbox", { name: /topic or study material/i }).fill("How a tiny test queue works");
    await page.getByRole("button", { name: /generate an animated lesson/i }).click();

    await expect(page.getByTestId("player-session")).toBeVisible({ timeout: 6000 });
    await pauseIfPlaying(page);

    // The answer streams below the stage and ends with follow-up suggestions.
    await expect(page.getByText("The API accepts a job and hands it to a worker")).toBeVisible({ timeout: 5000 });
    await expect(page.getByText("A failed job waits briefly and is then retried safely.")).toBeVisible();
    await expect(page.getByRole("button", { name: "What happens when a job fails?" })).toBeVisible();
    const followUpInput = page.getByLabel("Ask a follow-up question");
    await expect(followUpInput).toBeVisible();

    // Heading click syncs the stage.
    const answerMain = page.locator(".answer-main");
    await answerMain.getByRole("button", { name: /Retry safely/ }).click();
    const flow = page.getByTestId("stage-flow");
    await expect(flow).toHaveAttribute("data-step", "5");
    await expect(page.locator('.answer-block[data-section-id="wrap-up"]')).toHaveClass(/is-active/);

    // Submit a follow-up; the scene updates with a new step and a second answer turn appears.
    await followUpInput.fill("How are failed jobs retried?");
    await page.getByRole("button", { name: "Send follow-up question" }).click();
    await expect(page.getByText("Updating the scene")).toBeVisible({ timeout: 3000 });
    await expect(page.locator(".answer-followup-status")).toBeVisible();

    await expect(
      page.getByRole("region", { name: "Follow-up: How are failed jobs retried?" }),
    ).toBeVisible({ timeout: 6000 });
    await expect(page.getByText("A delayed retry waits before trying again")).toBeVisible();
    await expect(page.getByRole("button", { name: "How many retries should be allowed?" })).toBeVisible();

    // The revised scene has 7 steps; clicking the new section heading jumps to step 7.
    await answerMain.getByRole("button", { name: /Retry later/ }).click();
    await expect(flow).toHaveAttribute("data-step", "7");
    await expect(page.getByText("Step 7 of 7", { exact: true }).first()).toBeVisible();
    await expect(page.locator('.answer-block[data-section-id="retry"]')).toHaveClass(/is-active/);
    await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();

    const calls = await page.evaluate(
      () => (window as unknown as { __apiCalls: Array<{ url: string; body: string }> }).__apiCalls,
    );
    expect(calls.map((call) => call.url)).toEqual([
      "/api/lessons",
      `/api/lessons/${lessonId}/follow-up`,
    ]);
    expect(JSON.parse(calls[1].body)).toEqual({ question: "How are failed jobs retried?" });
    expect(errors).toEqual([]);
  });

  test("a follow-up error can be retried and a failed diagram still streams its written answer", async ({ page }) => {
    const errors = collectErrors(page);
    const lessonId = "lesson-ui-2";

    // First: diagram failure on generation, then a retry that succeeds.
    await scriptApi(page, [
      {
        match: "lesson",
        chunks: [
          { delay: 0, text: sse("meta", { lessonId: "failed-1", cached: false }) },
          { delay: 20, text: sse("progress", { stage: "planning", message: "Planning the explanation" }) },
          { delay: 30, text: sse("progress", { stage: "building", message: "Building the scene", attempt: 1 }) },
          { delay: 30, text: sse("progress", { stage: "checking", message: "Found 1 issue — asking for a fix", attempt: 1 }) },
          {
            delay: 40,
            text: sse("diagram-error", {
              message:
                "The scene did not pass validation after 3 attempts. The diagram was not shown so a broken animation never plays.",
            }),
          },
          { delay: 30, text: sse("progress", { stage: "answering", message: "Writing the written answer instead" }) },
          { delay: 20, text: sse("answer-plan", { turnIndex: 0, sections: [{ id: "answer", heading: "Answer", stepIds: [] }] }) },
          {
            delay: 60,
            text: sse("answer-delta", {
              turnIndex: 0,
              sectionId: "answer",
              delta: "A job queue lets an API reply before slow work finishes.",
            }),
          },
          {
            delay: 40,
            text: sse("answer-done", {
              turnIndex: 0,
              followUps: ["How are failed jobs retried?"],
              sections: [
                {
                  id: "answer",
                  heading: "Answer",
                  stepIds: [],
                  body: "A job queue lets an API reply before slow work finishes.",
                },
              ],
            }),
          },
          { delay: 0, text: sse("done", { lessonId: "failed-1", saved: false, diagramFailed: true }) },
        ],
      },
      { match: "lesson", chunks: lessonSuccessChunks(lessonId) },
    ]);

    await page.goto("/");
    await page.getByRole("textbox", { name: /topic or study material/i }).fill("Explain the test queue");
    await page.getByRole("button", { name: /generate an animated lesson/i }).click();

    await expect(page.getByTestId("failed-diagram-session")).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole("heading", { name: "The diagram could not be built" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 3, name: "Answer" })).toBeVisible();
    await expect(page.getByText("A job queue lets an API reply before slow work finishes.")).toBeVisible();
    await expect(page.getByLabel("Ask a follow-up question")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Retry diagram/ })).toBeVisible();

    // Retrying builds a fresh scene and answer; the player replaces the error view.
    await page.getByRole("button", { name: /Retry diagram/ }).click();
    await expect(page.getByTestId("player-session")).toBeVisible({ timeout: 6000 });
    await expect(page.getByText("The API accepts a job and hands it to a worker")).toBeVisible();
    await pauseIfPlaying(page);

    const calls = await page.evaluate(
      () => (window as unknown as { __apiCalls: Array<{ url: string; body: string }> }).__apiCalls,
    );
    expect(calls).toHaveLength(2);
    expect(JSON.parse(calls[0].body)).toEqual({ input: "Explain the test queue" });
    expect(JSON.parse(calls[1].body)).toEqual({ input: "Explain the test queue" });
    expect(errors).toEqual([]);
  });

  test("retrying a failed follow-up on an example reuses the example id until it succeeds", async ({ page }) => {
    const errors = collectErrors(page);
    await scriptApi(page, [
      {
        match: "follow-up",
        chunks: [
          { delay: 0, text: sse("meta", { lessonId: "derived-failed-1", cached: false }) },
          { delay: 20, text: sse("progress", { stage: "answering", message: "Writing the follow-up answer" }) },
          { delay: 20, text: sse("answer-plan", { turnIndex: 1, sections: [{ id: "connection", heading: "Connection basics", stepIds: ["s1"] }] }) },
          {
            delay: 30,
            text: sse("error", {
              scope: "answer",
              code: "rate_limit",
              message: "The AI provider is busy. Please try again shortly.",
              retryable: true,
            }),
          },
          { delay: 0, text: sse("done", { lessonId: "derived-failed-1", saved: false }) },
        ],
      },
      {
        match: "follow-up",
        chunks: [
          { delay: 0, text: sse("meta", { lessonId: "derived-saved-2", cached: false }) },
          { delay: 20, text: sse("progress", { stage: "answering", message: "Writing the follow-up answer" }) },
          { delay: 20, text: sse("answer-plan", { turnIndex: 1, sections: [{ id: "connection", heading: "Connection basics", stepIds: ["s1"] }] }) },
          {
            delay: 30,
            text: sse("answer-delta", {
              turnIndex: 1,
              sectionId: "connection",
              delta: "A failed follow-up on an example still retries from the original example.",
            }),
          },
          {
            delay: 30,
            text: sse("answer-done", {
              turnIndex: 1,
              followUps: ["What should happen next?"],
              sections: [
                {
                  id: "connection",
                  heading: "Connection basics",
                  stepIds: ["s1"],
                  body: "A failed follow-up on an example still retries from the original example.",
                },
              ],
            }),
          },
          { delay: 0, text: sse("done", { lessonId: "derived-saved-2", saved: true, diagramFailed: false }) },
        ],
      },
    ]);

    await openExample(page, "Redis caching");
    await expect(page.locator(".workspace-topic-meta")).toContainText("Hand-built example");
    await page.getByLabel("Ask a follow-up question").fill("Why does the connection matter?");
    await page.getByRole("button", { name: "Send follow-up question" }).click();

    await expect(page.getByText("The AI provider is busy. Please try again shortly.")).toBeVisible();
    // The failed attempt kept the original example id and removed the empty placeholder turn.
    await expect(page.locator(".answer-turn")).toHaveCount(1);
    await page.getByRole("button", { name: /Try again/ }).click();

    await expect(
      page.getByText("A failed follow-up on an example still retries from the original example."),
    ).toBeVisible({ timeout: 5000 });
    await expect(page.locator(".answer-turn")).toHaveCount(2);
    await expect(page.locator(".workspace-topic-meta")).toContainText("AI lesson");

    const calls = await page.evaluate(
      () => (window as unknown as { __apiCalls: Array<{ url: string; body: string }> }).__apiCalls,
    );
    expect(calls.map((call) => call.url)).toEqual([
      "/api/lessons/example-redis/follow-up",
      "/api/lessons/example-redis/follow-up",
    ]);
    expect(JSON.parse(calls[0].body)).toEqual({ question: "Why does the connection matter?" });
    expect(JSON.parse(calls[1].body)).toEqual({ question: "Why does the connection matter?" });
    expect(errors).toEqual([]);
  });

  test("a follow-up failure shows an error with Try again and keeps the previous turns", async ({ page }) => {
    const errors = collectErrors(page);
    const lessonId = "lesson-ui-3";
    await scriptApi(page, [
      { match: "lesson", chunks: lessonSuccessChunks(lessonId) },
      {
        match: "follow-up",
        chunks: [
          { delay: 0, text: sse("meta", { lessonId, cached: false }) },
          { delay: 20, text: sse("progress", { stage: "planning", message: "Planning the update" }) },
          { delay: 20, text: sse("progress", { stage: "building", message: "Updating the scene", attempt: 1 }) },
          {
            delay: 40,
            text: sse("error", {
              scope: "answer",
              code: "rate_limit",
              message: "The AI provider is busy. Please try again shortly.",
              retryable: true,
            }),
          },
          { delay: 0, text: sse("done", { lessonId, saved: false }) },
        ],
      },
      {
        match: "follow-up",
        chunks: [
          { delay: 0, text: sse("meta", { lessonId, cached: false }) },
          { delay: 20, text: sse("progress", { stage: "answering", message: "Writing the follow-up answer" }) },
          { delay: 20, text: sse("answer-plan", { turnIndex: 1, sections: TINY_PLAN }) },
          {
            delay: 40,
            text: sse("answer-delta", {
              turnIndex: 1,
              sectionId: "work",
              delta: "The page polls while the worker keeps going.",
            }),
          },
          {
            delay: 30,
            text: sse("answer-done", {
              turnIndex: 1,
              followUps: ["How often should the page poll?"],
              sections: [
                {
                  id: "work",
                  heading: "Check progress",
                  stepIds: ["s3", "s4"],
                  body: "The page polls while the worker keeps going.",
                },
              ],
            }),
          },
          { delay: 0, text: sse("done", { lessonId, saved: true, diagramFailed: false }) },
        ],
      },
    ]);

    await page.goto("/");
    await page.getByRole("textbox", { name: /topic or study material/i }).fill("How a tiny test queue works");
    await page.getByRole("button", { name: /generate an animated lesson/i }).click();
    await expect(page.getByTestId("player-session")).toBeVisible({ timeout: 6000 });
    await pauseIfPlaying(page);
    await expect(page.getByLabel("Ask a follow-up question")).toBeVisible({ timeout: 5000 });

    await page.getByLabel("Ask a follow-up question").fill("How does polling work?");
    await page.getByRole("button", { name: "Send follow-up question" }).click();

    await expect(page.getByText("The AI provider is busy. Please try again shortly.")).toBeVisible({
      timeout: 5000,
    });
    await expect(page.locator(".answer-turn")).toHaveCount(1);
    await expect(page.getByRole("button", { name: /Try again/ })).toBeVisible();

    await page.getByRole("button", { name: /Try again/ }).click();
    await expect(page.getByText("The page polls while the worker keeps going.")).toBeVisible({
      timeout: 5000,
    });
    await expect(page.locator(".answer-turn")).toHaveCount(2);
    await expect(page.getByRole("button", { name: "How often should the page poll?" })).toBeVisible();
    await expect(page.getByText("The AI provider is busy. Please try again shortly.")).toHaveCount(0);

    const calls = await page.evaluate(
      () => (window as unknown as { __apiCalls: Array<{ body: string }> }).__apiCalls,
    );
    expect(calls).toHaveLength(3);
    expect(JSON.parse(calls[1].body)).toEqual({ question: "How does polling work?" });
    expect(JSON.parse(calls[2].body)).toEqual({ question: "How does polling work?" });
    expect(errors).toEqual([]);
  });
});
