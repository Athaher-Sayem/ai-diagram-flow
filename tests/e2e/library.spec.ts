import { expect, test, type Page } from "@playwright/test";
import { collectErrors } from "./helpers";

const LESSON_ONE = "11111111-1111-4111-8111-111111111111";
const LESSON_TWO = "22222222-2222-4222-8222-222222222222";

const ENTRIES = [
  {
    id: LESSON_ONE,
    topic: "How caching works",
    title: "How Caching Works",
    template: "architecture",
    stepCount: 6,
    chapterCount: 4,
    updatedAt: new Date().toISOString(),
    shareId: "share1234567",
  },
  {
    id: LESSON_TWO,
    topic: "How loops work",
    title: "Fresh lesson",
    template: "loop",
    stepCount: 9,
    chapterCount: 0,
    updatedAt: "2026-01-01T00:00:00.000Z",
    shareId: null,
  },
];

async function mockLibraryApi(page: Page, entries: typeof ENTRIES = ENTRIES) {
  const calls: string[] = [];
  await page.route("**/api/history", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ entries }),
    });
  });
  await page.route("**/api/lessons/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    calls.push(`${request.method()} ${path}`);
    if (request.method() === "POST" && path === `/api/lessons/${LESSON_TWO}/share`) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ shareId: "newshare1234", path: "/s/newshare1234" }),
      });
      return;
    }
    if (request.method() === "DELETE" && path === `/api/lessons/${LESSON_ONE}/share`) {
      await route.fulfill({ status: 204, body: "" });
      return;
    }
    if (request.method() === "DELETE" && path === `/api/lessons/${LESSON_TWO}`) {
      await route.fulfill({ status: 204, body: "" });
      return;
    }
    await route.fulfill({
      status: 404,
      contentType: "application/json",
      body: JSON.stringify({ error: { code: "not_found", message: "Not found" } }),
    });
  });
  return calls;
}

test.describe("library", () => {
  test("lists saved lessons, copies an existing share link, and keeps the URL untouched", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const errors = collectErrors(page);
    const calls = await mockLibraryApi(page);
    await page.goto("/library");

    await expect(page.getByRole("heading", { level: 1, name: "Library" })).toBeVisible();
    const cards = page.getByTestId("library-card");
    await expect(cards).toHaveCount(2);
    await expect(cards.nth(0)).toContainText("How Caching Works");
    await expect(cards.nth(0)).toContainText("4 chapters");
    await expect(cards.nth(0)).toContainText("6 steps");
    await expect(cards.nth(0)).toContainText("Public link active: /s/share1234567");
    await expect(cards.nth(1)).toContainText("Fresh lesson");
    await expect(cards.nth(1)).toContainText("9 steps");
    await expect(cards.nth(1)).not.toContainText("chapters");
    await expect(cards.nth(1).getByRole("link", { name: /Open lesson: Fresh lesson/ })).toHaveAttribute(
      "href",
      `/lessons/${LESSON_TWO}`,
    );

    await page.getByRole("button", { name: /Copy link for How Caching Works/ }).click();
    const expectedUrl = `${new URL(page.url()).origin}/s/share1234567`;
    await expect(page.getByTestId("library-status")).toContainText(expectedUrl);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(expectedUrl);
    expect(calls).toEqual([]);
    expect(errors).toEqual([]);
  });

  test("creates, revokes and deletes lessons with proper API calls and inline confirmation", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const errors = collectErrors(page);
    const calls = await mockLibraryApi(page);
    await page.goto("/library");
    await expect(page.getByTestId("library-card")).toHaveCount(2);

    // Create a share link for the entry without one, copy it and show it.
    await page.getByRole("button", { name: /Create share link for Fresh lesson/ }).click();
    await expect(page.getByRole("button", { name: /Copy link for Fresh lesson/ })).toBeVisible();
    const newUrl = `${new URL(page.url()).origin}/s/newshare1234`;
    await expect(page.getByTestId("library-status")).toContainText(newUrl);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(newUrl);
    await expect(page.getByText("Public link active: /s/newshare1234")).toBeVisible();

    // Revoke the other entry's share link.
    await page.getByRole("button", { name: /Revoke link for How Caching Works/ }).click();
    await expect(page.getByTestId("library-status")).toContainText("Share link revoked");
    await expect(page.getByText("Public link active: /s/share1234567")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /Create share link for How Caching Works/ }),
    ).toBeVisible();

    // Delete needs the inline confirmation step.
    await page.getByRole("button", { name: /Delete lesson Fresh lesson/ }).click();
    expect(calls).not.toContain(`DELETE /api/lessons/${LESSON_TWO}`);
    await page.getByRole("button", { name: /Confirm delete Fresh lesson/ }).click();
    await expect(page.getByTestId("library-card")).toHaveCount(1);
    await expect(page.getByTestId("library-status")).toContainText('Deleted "Fresh lesson"');
    await expect(page.getByRole("link", { name: /Open lesson: Fresh lesson/ })).toHaveCount(0);

    expect(calls).toEqual([
      `POST /api/lessons/${LESSON_TWO}/share`,
      `DELETE /api/lessons/${LESSON_ONE}/share`,
      `DELETE /api/lessons/${LESSON_TWO}`,
    ]);
    expect(errors).toEqual([]);
  });

  test("shows the empty state when the visitor has no lessons", async ({ page }) => {
    const errors = collectErrors(page);
    await mockLibraryApi(page, []);
    await page.goto("/library");
    await expect(page.getByTestId("library-empty")).toContainText("No saved lessons yet");
    await expect(page.getByRole("link", { name: "Start with a topic" })).toHaveAttribute("href", "/");
    expect(errors).toEqual([]);
  });

  test("shows a load error with a working retry", async ({ page }) => {
    const errors = collectErrors(page);
    let fail = true;
    await page.route("**/api/history", async (route) => {
      if (fail) {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({
            error: {
              code: "history_unavailable",
              message: "Could not load your history right now. Please try again.",
            },
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ entries: [ENTRIES[0]] }),
      });
    });
    await page.goto("/library");
    const errorBox = page.getByTestId("library-error");
    await expect(errorBox).toContainText("Could not load your history right now. Please try again.");
    fail = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByTestId("library-card")).toHaveCount(1);
    await expect(errorBox).toHaveCount(0);
    expect(errors.filter((entry) => !/status of 500/.test(entry))).toEqual([]);
  });
});
