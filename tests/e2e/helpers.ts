import { expect, type Page } from "@playwright/test";
import { TINY_SCENE } from "../fixtures/positioned-scene";

export type Chunk = { delay: number; text: string };
export type ApiScript = { match: "lesson" | "follow-up"; chunks: Chunk[] };

export function sse(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export function sseChunks(events: Array<{ event: string; data: unknown }>, delay = 15): Chunk[] {
  return events.map((item) => ({ delay, text: sse(item.event, item.data) }));
}

export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  return errors;
}

export async function mockHistory(
  page: Page,
  handler: (requestCount: number) => { status?: number; body: unknown },
): Promise<{ calls: () => number }> {
  let calls = 0;
  await page.route("**/api/history", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    calls += 1;
    const result = handler(calls);
    await route.fulfill({
      status: result.status ?? 200,
      contentType: "application/json",
      body: JSON.stringify(result.body),
    });
  });
  return { calls: () => calls };
}

export async function emptyHistory(page: Page): Promise<void> {
  await mockHistory(page, () => ({ body: { entries: [] } }));
}

/** Overrides fetch in the page for /api/lessons and follow-up SSE calls. */
export async function scriptLessonApi(page: Page, scripts: ApiScript[]): Promise<void> {
  await page.addInitScript(
    ({ scripted }) => {
      const state = {
        calls: [] as Array<{ url: string; body: string }>,
        counts: {} as Record<string, number>,
      };
      (window as unknown as { __apiCalls: typeof state.calls }).__apiCalls = state.calls;
      const realFetch = window.fetch.bind(window);
      window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const rawUrl =
          typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        const path = new URL(rawUrl, window.location.origin).pathname;
        const isLesson = path === "/api/lessons";
        const isFollowUp = path.startsWith("/api/lessons/") && path.endsWith("/follow-up");
        if (!isLesson && !isFollowUp) return realFetch(input, init);
        // React Strict Mode mounts effects twice in dev: the first generation is
        // aborted synchronously before the mock stream starts. Ignore it, like a
        // real fetch would reject with AbortError without reaching the server.
        await Promise.resolve();
        if (init?.signal?.aborted) {
          throw new DOMException("The operation was aborted.", "AbortError");
        }
        const kind = isFollowUp ? "follow-up" : "lesson";
        const index = state.counts[kind] ?? 0;
        state.counts[kind] = index + 1;
        state.calls.push({ url: path, body: typeof init?.body === "string" ? init.body : "" });
        const candidates = scripted.filter((script) => script.match === kind);
        const script = candidates[Math.min(index, candidates.length - 1)];
        const encoder = new TextEncoder();
        const signal = init?.signal;
        const stream = new ReadableStream<Uint8Array>({
          async start(controller) {
            for (const chunk of script?.chunks ?? []) {
              if (chunk.delay > 0) await new Promise((resolve) => setTimeout(resolve, chunk.delay));
              if (signal?.aborted) {
                controller.error(new DOMException("The operation was aborted.", "AbortError"));
                return;
              }
              controller.enqueue(encoder.encode(chunk.text));
            }
            controller.close();
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { "Content-Type": "text/event-stream" },
        });
      };
    },
    { scripted: scripts },
  );
}

export type PlannedStepFixture = {
  id: string;
  title: string;
  concept: string;
  craft: { visual: string | null; code: boolean };
  isFailure: boolean;
};

export type ChapterFixture = {
  id: string;
  heading: string;
  takeaway: string;
  stepIds: string[];
  steps: PlannedStepFixture[];
  checkpoint: { question: string; answer: string } | null;
};

export type PlanFixture = {
  version: 1;
  template: "architecture" | "sequence" | "pipeline" | "loop" | "tree";
  estimatedMinutes: number;
  chapters: ChapterFixture[];
};

/** Builds a plan aligned with TINY_SCENE's steps (intro/work/wrap-up chapters). */
export function tinyScenePlan(): PlanFixture {
  const groups: Array<{ id: string; heading: string; takeaway: string; stepIndexes: number[] }> = [
    {
      id: "intro",
      heading: "Queue the job",
      takeaway: "The API accepts a job and hands it to a worker.",
      stepIndexes: [0, 1],
    },
    {
      id: "work",
      heading: "Check progress",
      takeaway: "Polling shows status without blocking the page.",
      stepIndexes: [2, 3],
    },
    {
      id: "wrap-up",
      heading: "Retry safely",
      takeaway: "A failed job waits briefly and is retried.",
      stepIndexes: [4, 5],
    },
  ];
  return {
    version: 1,
    template: "architecture",
    estimatedMinutes: 3,
    chapters: groups.map((group) => {
      const steps = group.stepIndexes.map((index) => {
        const step = TINY_SCENE.steps[index];
        return {
          id: step.id,
          title: step.title,
          concept: step.narration,
          craft: {
            visual: step.visual?.type ?? null,
            code: "code" in step ? Boolean(step.code) : false,
          },
          isFailure: false,
        };
      });
      return {
        id: group.id,
        heading: group.heading,
        takeaway: group.takeaway,
        stepIds: steps.map((step) => step.id),
        steps,
        checkpoint: {
          question: `What happens in "${group.heading}"?`,
          answer: group.takeaway,
        },
      };
    }),
  };
}

export function planSections(plan: PlanFixture) {
  return plan.chapters.map((chapter) => ({
    id: chapter.id,
    heading: chapter.heading,
    stepIds: chapter.stepIds,
  }));
}

export function planAnswerSections(plan: PlanFixture, bodyPrefix = "Prose for") {
  return plan.chapters.map((chapter) => ({
    id: chapter.id,
    heading: chapter.heading,
    stepIds: chapter.stepIds,
    body: `${bodyPrefix} ${chapter.id}: ${chapter.takeaway}`,
  }));
}

export async function pauseIfPlaying(page: Page): Promise<void> {
  const pause = page.getByRole("button", { name: "Pause", exact: true });
  if (await pause.isVisible().catch(() => false)) await pause.click();
}

export async function openExample(page: Page, name: string): Promise<void> {
  await page.goto("/");
  await page
    .getByRole("link", { name: new RegExp(`Play the example:[\\s\\S]*${name}`, "i") })
    .click();
  await expect(page).toHaveURL(/\/examples\//);
  await expect(page.getByTestId("stage-flow")).toBeVisible();
  await pauseIfPlaying(page);
}
