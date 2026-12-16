import { expect, test, type Page, type Route } from "@playwright/test";
import { TINY_POSITIONED, TINY_SCENE } from "../fixtures/positioned-scene";

const LESSON_ID = "11111111-1111-4111-8111-111111111111";

const INITIAL_SECTIONS = [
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

const ANSWER_PLAN = INITIAL_SECTIONS.map(({ id, heading, stepIds }) => ({ id, heading, stepIds }));

function sse(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

function lessonStream(lessonId: string, saved: boolean): string {
  return [
    sse("meta", { lessonId, cached: false }),
    sse("scene-ready", { lessonId, scene: TINY_SCENE, positioned: TINY_POSITIONED }),
    sse("answer-plan", { turnIndex: 0, sections: ANSWER_PLAN }),
    ...INITIAL_SECTIONS.map((section) =>
      sse("answer-delta", { turnIndex: 0, sectionId: section.id, delta: section.body }),
    ),
    sse("answer-done", {
      turnIndex: 0,
      followUps: ["What happens when a job fails?"],
      sections: INITIAL_SECTIONS,
    }),
    sse("done", { lessonId, saved, diagramFailed: false }),
  ].join("");
}

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  return errors;
}

async function fulfillJson(route: Route, status: number, data: unknown) {
  await route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(data),
  });
}

test.describe("history, reopen and share links", () => {
  test("history lists saved lessons for this visitor and reopens one without calling the AI", async ({ page }) => {
    const errors = collectErrors(page);
    const calls: string[] = [];
    const entry = {
      id: LESSON_ID,
      topic: "How a tiny test queue works",
      title: TINY_SCENE.title,
      template: "architecture",
      stepCount: 6,
      updatedAt: new Date().toISOString(),
      shareId: null,
    };
    const lesson = {
      id: LESSON_ID,
      topic: entry.topic,
      positioned: TINY_POSITIONED,
      turns: [
        {
          id: "turn-1",
          question: null,
          sections: INITIAL_SECTIONS,
          followUps: ["What happens when a job fails?"],
        },
      ],
      isExample: false,
      saved: true,
      shareId: null,
    };

    await page.route("**/api/**", async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      calls.push(`${request.method()} ${path}`);
      if (request.method() === "GET" && path === "/api/history") {
        return fulfillJson(route, 200, { entries: [entry] });
      }
      if (request.method() === "GET" && path === `/api/lessons/${LESSON_ID}`) {
        return fulfillJson(route, 200, { lesson });
      }
      return fulfillJson(route, 404, { error: { code: "not_found", message: "Not found" } });
    });

    await page.goto("/");
    // The header badge reflects the history loaded on mount.
    await expect(page.locator(".history-count")).toHaveText("1");
    await page.getByRole("button", { name: /^History/ }).click();
    await expect(page.getByRole("heading", { name: "History" })).toBeVisible();
    await expect(page.getByRole("button", { name: /How a tiny test queue works/ })).toBeVisible();

    await page.getByRole("button", { name: /How a tiny test queue works/ }).click();
    await expect(page.getByTestId("stage-flow")).toBeVisible();
    await expect(page.locator(".workspace-topic-title")).toHaveText("How a tiny test queue works");
    await expect(page.locator(".workspace-topic-meta")).toContainText("AI lesson");
    await expect(page.getByText("The API accepts a job and hands it to a worker, so the reply stays fast.")).toBeVisible();
    await expect(
      page.locator(".answer-main").getByRole("heading", { name: /Queue the job/ }),
    ).toBeVisible();

    // Only non-AI endpoints were called.
    expect(calls).toContain("GET /api/history");
    expect(calls).toContain(`GET /api/lessons/${LESSON_ID}`);
    expect(calls.filter((call) => call === "POST /api/lessons")).toEqual([]);
    expect(errors).toEqual([]);
  });

  test("history shows the server error message and can be retried", async ({ page }) => {
    const errors = collectErrors(page);
    let failHistory = true;
    await page.route("**/api/**", async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (request.method() === "GET" && path === "/api/history") {
        if (failHistory) {
          return fulfillJson(route, 500, {
            error: {
              code: "history_unavailable",
              message: "Could not load your history right now. Please try again.",
            },
          });
        }
        return fulfillJson(route, 200, { entries: [] });
      }
      return fulfillJson(route, 404, { error: { code: "not_found", message: "Not found" } });
    });

    await page.goto("/");
    await expect(page.getByRole("button", { name: /^History/ })).toBeVisible();
    await page.getByRole("button", { name: /^History/ }).click();
    // Opening history refreshes it; the request fails and the panel explains why.
    await expect(page.locator('.history-panel [role="alert"]')).toContainText(
      "Could not load your history right now.",
    );
    await expect(page.getByText("No saved lessons yet")).toHaveCount(0);

    // Clicking History again refetches and clears the error.
    failHistory = false;
    await page.getByRole("button", { name: /^History/ }).click();
    await expect(
      page.getByText("No saved lessons yet. Generate a lesson and it will show up here."),
    ).toBeVisible();
    // The browser logs the intentional 500 responses as console errors.
    expect(errors.filter((entry) => !/status of 500/.test(entry))).toEqual([]);
  });

  test("a saved lesson can be shared and the link is shown and copied", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const errors = collectErrors(page);
    const shareCalls: string[] = [];

    await page.route("**/api/**", async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (request.method() === "GET" && path === "/api/history") {
        return fulfillJson(route, 200, { entries: [] });
      }
      if (request.method() === "POST" && path === "/api/lessons") {
        return route.fulfill({
          status: 200,
          contentType: "text/event-stream",
          body: lessonStream(LESSON_ID, true),
        });
      }
      if (request.method() === "POST" && path === `/api/lessons/${LESSON_ID}/share`) {
        shareCalls.push(path);
        return fulfillJson(route, 200, { shareId: "abc123XYZ_-", path: "/s/abc123XYZ_-" });
      }
      return fulfillJson(route, 404, { error: { code: "not_found", message: "Not found" } });
    });

    await page.goto("/");
    await expect(page.getByRole("button", { name: "Share" })).toHaveCount(0);
    await page.getByRole("textbox", { name: /topic or study material/i }).fill("How a tiny test queue works");
    await page.getByRole("button", { name: /generate an animated lesson/i }).click();
    await expect(page.getByTestId("stage-flow")).toBeVisible({ timeout: 5000 });

    const shareButton = page.getByRole("button", { name: "Share", exact: true });
    await expect(shareButton).toBeVisible({ timeout: 4000 });
    await shareButton.click();

    const expectedUrl = `${new URL(page.url()).origin}/s/abc123XYZ_-`;
    await expect(page.getByRole("button", { name: "Link copied" })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Share link ready" })).toContainText(
      expectedUrl,
    );
    expect(shareCalls).toEqual([`/api/lessons/${LESSON_ID}/share`]);
    const clipboard = await page.evaluate(() => navigator.clipboard.readText());
    expect(clipboard).toBe(expectedUrl);
    expect(errors).toEqual([]);
  });

  test("a share failure shows an error without hiding the lesson", async ({ page }) => {
    const errors = collectErrors(page);
    await page.route("**/api/**", async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (request.method() === "GET" && path === "/api/history") {
        return fulfillJson(route, 200, { entries: [] });
      }
      if (request.method() === "POST" && path === "/api/lessons") {
        return route.fulfill({
          status: 200,
          contentType: "text/event-stream",
          body: lessonStream(LESSON_ID, true),
        });
      }
      if (request.method() === "POST" && path === `/api/lessons/${LESSON_ID}/share`) {
        return fulfillJson(route, 500, {
          error: { code: "share_failed", message: "Could not create a share link right now." },
        });
      }
      return fulfillJson(route, 404, { error: { code: "not_found", message: "Not found" } });
    });

    await page.goto("/");
    await page.getByRole("textbox", { name: /topic or study material/i }).fill("How a tiny test queue works");
    await page.getByRole("button", { name: /generate an animated lesson/i }).click();
    const shareButton = page.getByRole("button", { name: "Share", exact: true });
    await expect(shareButton).toBeVisible({ timeout: 5000 });
    await shareButton.click();

    await expect(page.getByRole("alert").filter({ hasText: "Could not create a share link right now." })).toBeVisible();
    await expect(page.getByTestId("stage-flow")).toBeVisible();
    await expect(page.getByRole("button", { name: "Share", exact: true })).toBeEnabled();
    // The browser logs the intentional 500 response as a console error.
    expect(errors.filter((entry) => !/status of 500/.test(entry))).toEqual([]);
  });
});
