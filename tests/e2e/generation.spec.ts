import { expect, test, type Page } from "@playwright/test";
import { TINY_POSITIONED, TINY_SCENE } from "../fixtures/positioned-scene";

type Chunk = { delay: number; text: string };
type ScriptedCall = {
  status: number;
  chunks?: Chunk[];
  rawBody?: string;
};

function sse(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

const TINY_PLAN = [
  { id: "intro", heading: "Queue the job", stepIds: ["s1", "s2"] },
  { id: "work", heading: "Check progress", stepIds: ["s3", "s4"] },
  { id: "wrap-up", heading: "Retry safely", stepIds: ["s5", "s6"] },
];

const TINY_SECTIONS = [
  {
    id: "intro",
    heading: "Queue the job",
    stepIds: ["s1", "s2"],
    body: "The API accepts a job and hands it to a worker.",
  },
  {
    id: "work",
    heading: "Check progress",
    stepIds: ["s3", "s4"],
    body: "The page polls the worker while the job runs.",
  },
  {
    id: "wrap-up",
    heading: "Retry safely",
    stepIds: ["s5", "s6"],
    body: "Failed jobs are retried safely and then finish.",
  },
];

function answerChunks(lessonId: string, baseDelay = 30): Chunk[] {
  return [
    {
      delay: baseDelay,
      text: sse("progress", { stage: "answering", message: "Writing the written answer" }),
    },
    {
      delay: baseDelay,
      text: sse("answer-plan", { turnIndex: 0, sections: TINY_PLAN }),
    },
    ...TINY_SECTIONS.flatMap((section) => [
      {
        delay: baseDelay,
        text: sse("answer-delta", { turnIndex: 0, sectionId: section.id, delta: section.body }),
      },
    ]),
    {
      delay: baseDelay,
      text: sse("answer-done", {
        turnIndex: 0,
        followUps: ["What happens when a job fails?", "How does polling work?"],
        sections: TINY_SECTIONS,
      }),
    },
    { delay: 0, text: sse("done", { lessonId, saved: true, diagramFailed: false }) },
  ];
}

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  return errors;
}

/** Override window.fetch for /api/lessons with scripted, streamed SSE responses. */
async function scriptLessonFetch(page: Page, calls: ScriptedCall[]) {
  await page.addInitScript(
    ({ scriptedCalls }) => {
      const state = { index: 0, requests: [] as Array<{ url: string; method: string; body: string }> };
      (window as unknown as { __lessonRequests: typeof state.requests }).__lessonRequests =
        state.requests;
      const realFetch = window.fetch.bind(window);
      window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
        if (!url.includes("/api/lessons")) return realFetch(input, init);
        state.requests.push({
          url,
          method: init?.method ?? "GET",
          body: typeof init?.body === "string" ? init.body : "",
        });
        const call = scriptedCalls[Math.min(state.index, scriptedCalls.length - 1)];
        state.index += 1;
        if (call.rawBody !== undefined) {
          return new Response(call.rawBody, {
            status: call.status,
            headers: { "Content-Type": "application/json" },
          });
        }
        const encoder = new TextEncoder();
        const stream = new ReadableStream<Uint8Array>({
          async start(controller) {
            for (const chunk of call.chunks ?? []) {
              if (chunk.delay > 0) await new Promise((resolve) => setTimeout(resolve, chunk.delay));
              controller.enqueue(encoder.encode(chunk.text));
            }
            controller.close();
          },
        });
        return new Response(stream, {
          status: call.status,
          headers: { "Content-Type": "text/event-stream" },
        });
      };
    },
    { scriptedCalls: calls },
  );
}

async function lessonRequests(page: Page) {
  return page.evaluate(
    () =>
      (window as unknown as { __lessonRequests: Array<{ url: string; method: string; body: string }> })
        .__lessonRequests,
  );
}

test.describe("live scene generation UI", () => {
  test("shows real progress stages and starts playing as soon as the scene is valid", async ({ page }) => {
    const errors = collectErrors(page);
    const lessonId = "lesson-tiny-1";

    await scriptLessonFetch(page, [
      {
        status: 200,
        chunks: [
          { delay: 0, text: sse("meta", { lessonId, cached: false }) },
          { delay: 100, text: sse("progress", { stage: "planning", message: "Planning the explanation", attempt: 1 }) },
          { delay: 400, text: sse("progress", { stage: "building", message: "Building the scene", attempt: 1 }) },
          {
            delay: 1200,
            text: sse("progress", {
              stage: "checking",
              message: "Found 1 issue — asking for a fix",
              attempt: 1,
            }),
          },
          {
            delay: 600,
            text: sse("progress", {
              stage: "building",
              message: "Rebuilding with the checker's feedback (attempt 2)",
              attempt: 2,
            }),
          },
          {
            delay: 400,
            text: sse("progress", { stage: "checking", message: "Scene passed validation", attempt: 2 }),
          },
          { delay: 200, text: sse("progress", { stage: "laying-out", message: "Setting the stage", attempt: 2 }) },
          {
            delay: 200,
            text: sse("scene-ready", {
              lessonId,
              scene: TINY_SCENE,
              positioned: TINY_POSITIONED,
            }),
          },
          ...answerChunks(lessonId, 40),
        ],
      },
    ]);

    await page.goto("/");
    await page.getByRole("textbox", { name: /topic or study material/i }).fill("How a tiny test queue works");
    await page.getByRole("button", { name: /generate an animated lesson/i }).click();

    // Real progress from the stream: the repair step is visible while waiting.
    await expect(page.getByRole("heading", { name: "Building your scene" })).toBeVisible();
    await expect(page.getByText("Planning the explanation")).toBeVisible();
    await expect(page.getByText("Found 1 issue — asking for a fix")).toBeVisible({ timeout: 4000 });

    // Playback starts as soon as the validated scene arrives, without waiting for done.
    await expect(page.getByTestId("player-session")).toBeVisible({ timeout: 5000 });
    await expect(
      page.getByRole("heading", { level: 1, name: TINY_SCENE.title }),
    ).toBeVisible();

    // Pause on the title shot, then step into the generated scene.
    await page.getByRole("button", { name: "Pause", exact: true }).click();
    await page.getByRole("button", { name: "Next step" }).click();
    await expect(page.getByTestId("stage-flow")).toHaveAttribute("data-step", "1");
    await expect(page.getByTestId("stage-flow")).toHaveAttribute("data-phase", "hold");
    await expect(page.getByTestId("stage-visual")).toContainText("Queue · example");
    await expect(page.getByRole("heading", { level: 2, name: "Queue the job" })).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Worker.*Processes one job at a time/i }),
    ).toBeVisible();

    // The written answer streams below and finishes with saved follow-up suggestions.
    await expect(page.getByText("The API accepts a job and hands it to a worker.")).toBeVisible({
      timeout: 4000,
    });
    await expect(page.getByRole("button", { name: "What happens when a job fails?" })).toBeVisible();

    const compactPrompt = page.getByRole("textbox", { name: /topic or study material/i });
    await expect(compactPrompt).toHaveValue("How a tiny test queue works");

    const requests = await lessonRequests(page);
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toContain("/api/lessons");
    expect(requests[0].method).toBe("POST");
    expect(JSON.parse(requests[0].body)).toEqual({ input: "How a tiny test queue works" });
    expect(errors).toEqual([]);
  });

  test("shows an actionable error and retries with the same topic", async ({ page }) => {
    const errors = collectErrors(page);
    const lessonId = "lesson-tiny-2";

    await scriptLessonFetch(page, [
      {
        status: 200,
        chunks: [
          { delay: 0, text: sse("meta", { lessonId: "failed-lesson", cached: false }) },
          { delay: 20, text: sse("progress", { stage: "planning", message: "Planning the explanation" }) },
          { delay: 20, text: sse("progress", { stage: "building", message: "Building the scene", attempt: 1 }) },
          {
            delay: 30,
            text: sse("error", {
              scope: "generation",
              code: "rate_limit",
              message:
                "The AI provider is busy or its usage limit was reached. Please try again shortly.",
              retryable: true,
            }),
          },
          { delay: 0, text: sse("done", { lessonId: "failed-lesson", saved: false }) },
        ],
      },
      {
        status: 200,
        chunks: [
          { delay: 0, text: sse("meta", { lessonId, cached: false }) },
          { delay: 20, text: sse("scene-ready", { lessonId, scene: TINY_SCENE, positioned: TINY_POSITIONED }) },
          ...answerChunks(lessonId, 10),
        ],
      },
    ]);

    await page.goto("/");
    await page.getByRole("textbox", { name: /topic or study material/i }).fill("Explain the test queue");
    await page.getByRole("button", { name: /generate an animated lesson/i }).click();

    await expect(
      page.getByRole("heading", { name: /we couldn't build this scene/i }),
    ).toBeVisible({ timeout: 5000 });
    await expect(page.getByText(/usage limit was reached/i)).toBeVisible();
    await expect(page.getByText("“Explain the test queue”")).toBeVisible();

    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByTestId("player-session")).toBeVisible({ timeout: 5000 });
    await expect(
      page.getByRole("heading", { level: 1, name: TINY_SCENE.title }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Pause", exact: true }).click();

    const requests = await lessonRequests(page);
    expect(requests).toHaveLength(2);
    expect(JSON.parse(requests[0].body)).toEqual({ input: "Explain the test queue" });
    expect(JSON.parse(requests[1].body)).toEqual({ input: "Explain the test queue" });
    expect(errors).toEqual([]);
  });

  test("shows a server validation error before any stream opens", async ({ page }) => {
    const errors = collectErrors(page);
    await scriptLessonFetch(page, [
      {
        status: 400,
        rawBody: JSON.stringify({
          error: { code: "invalid_input", message: "Enter a topic or paste study material first." },
        }),
      },
    ]);

    await page.goto("/");
    await page.getByRole("textbox", { name: /topic or study material/i }).fill("x");
    await page.getByRole("button", { name: /generate an animated lesson/i }).click();

    await expect(
      page.getByRole("heading", { name: /we couldn't build this scene/i }),
    ).toBeVisible();
    await expect(page.getByText(/Enter a topic or paste study material first/i)).toBeVisible();
    await page.getByRole("button", { name: "Edit topic" }).click();
    await expect(page.getByRole("textbox", { name: /topic or study material/i })).toHaveValue("x");
    expect(errors).toEqual([]);
  });
});
