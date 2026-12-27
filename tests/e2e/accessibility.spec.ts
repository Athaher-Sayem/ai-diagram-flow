import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { collectErrors, emptyHistory, mockHistory } from "./helpers";

async function seriousViolations(page: Page, label: string): Promise<string[]> {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  return results.violations
    .filter((violation) => ["critical", "serious"].includes(violation.impact ?? ""))
    .map(
      (violation) =>
        `${label}: [${violation.impact}] ${violation.id}: ${violation.help} — ${violation.nodes
          .slice(0, 3)
          .map((node) => node.target.join(" "))
          .join(", ")}`,
    );
}

async function tabTo(page: Page, matcher: RegExp, max = 25): Promise<boolean> {
  for (let index = 0; index < max; index += 1) {
    await page.keyboard.press("Tab");
    const info = await page.evaluate(() => {
      const active = document.activeElement as HTMLElement | null;
      if (!active || active === document.body || active === document.documentElement) {
        return { text: "", label: "" };
      }
      return {
        text: active.textContent ?? "",
        label: active.getAttribute("aria-label") ?? "",
      };
    });
    if (matcher.test(info.text) || matcher.test(info.label)) return true;
  }
  return false;
}

async function tabToSelector(page: Page, selector: string, max = 40): Promise<boolean> {
  for (let index = 0; index < max; index += 1) {
    await page.keyboard.press("Tab");
    const focused = await page.evaluate(
      (target) => document.activeElement?.matches(target) ?? false,
      selector,
    );
    if (focused) return true;
  }
  return false;
}

test.describe("accessibility audit (daylight theme)", () => {
  test("landing, example lesson, theater overlay and library have no serious or critical axe violations", async ({ page }) => {
    test.slow();
    await emptyHistory(page);
    await page.goto("/");
    // Let entrance motion finish so opacity is at its settled 1.0 value.
    await page.waitForTimeout(700);
    expect(await seriousViolations(page, "landing")).toEqual([]);

    await page.goto("/examples/redis");
    await expect(page.getByTestId("stage-flow")).toBeVisible();
    await page.waitForTimeout(700);
    expect(await seriousViolations(page, "lesson")).toEqual([]);

    await page.getByRole("button", { name: "Reveal answer" }).first().click();
    await page.getByTestId("stage-flow").scrollIntoViewIfNeeded();
    await page.waitForTimeout(700);
    expect(await seriousViolations(page, "lesson with controls")).toEqual([]);

    await page.getByRole("button", { name: "Play in theater" }).click();
    const overlay = page.getByRole("dialog", { name: "Theater mode" });
    await expect(overlay).toBeVisible();
    await page.waitForTimeout(700);
    const theater = await new AxeBuilder({ page })
      .include('[role="dialog"][aria-label="Theater mode"]')
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    const theaterSerious = theater.violations
      .filter((violation) => ["critical", "serious"].includes(violation.impact ?? ""))
      .map((violation) => `theater: ${violation.id}: ${violation.help}`);
    expect(theaterSerious).toEqual([]);
    await page.keyboard.press("Escape");

    await page.unroute("**/api/history");
    await mockHistory(page, () => ({
      body: {
        entries: [
          {
            id: "11111111-1111-4111-8111-111111111111",
            topic: "How caching works",
            title: "How Caching Works",
            template: "architecture",
            stepCount: 6,
            chapterCount: 4,
            updatedAt: new Date().toISOString(),
            shareId: "share1234567",
          },
        ],
      },
    }));
    await page.goto("/library");
    await expect(page.getByTestId("library-card")).toHaveCount(1);
    await page.waitForTimeout(700);
    expect(await seriousViolations(page, "library")).toEqual([]);
  });
});

test.describe("keyboard-only and reduced motion", () => {
  test("the whole lesson works from the keyboard: open, play, step, checkpoint, theater, block popover", async ({ page }) => {
    const errors = collectErrors(page);
    await emptyHistory(page);
    await page.goto("/");

    // Tab to the Redis example cover and open it with Enter.
    const reachedCover = await tabTo(page, /Play the example:[\s\S]*Redis caching/i, 25);
    expect(reachedCover).toBe(true);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/examples\/redis$/);
    const flow = page.getByTestId("stage-flow");
    await expect(flow).toBeVisible();
    await expect(flow).toHaveAttribute("data-step", "1");

    // The server sends visible HTML first. Wait until React has taken over the
    // player, otherwise a slow machine loses the first key press.
    await page.waitForFunction(() => {
      const button = [...document.querySelectorAll("button")].find(
        (node) => (node.getAttribute("aria-label") ?? node.textContent)?.trim() === "Play",
      );
      return !!button && Object.keys(button).some((key) => key.startsWith("__reactProps"));
    });

    // Ensure focus is on the document body, then drive the player with shortcuts.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("Space");
    await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
    await page.keyboard.press("Space");
    await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();

    await page.keyboard.press("ArrowRight");
    await expect(flow).toHaveAttribute("data-step", "2");
    await page.keyboard.press("ArrowLeft");
    await expect(flow).toHaveAttribute("data-step", "1");

    // Checkpoint reveal with Enter, hide with Space.
    const checkpoint = page.getByTestId("checkpoint-card").first();
    await checkpoint.getByRole("button", { name: "Reveal answer" }).focus();
    await page.keyboard.press("Enter");
    await expect(checkpoint.getByRole("button", { name: "Hide answer" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await checkpoint.getByRole("button", { name: "Hide answer" }).focus();
    await page.keyboard.press("Space");
    await expect(checkpoint.getByRole("button", { name: "Reveal answer" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );

    // Tab to a visible stage block and open/close its explanation with Enter and Escape.
    const nodeCard = page.locator(".scene-node-card").first();
    await nodeCard.focus();
    await page.keyboard.press("Enter");
    const popover = page.getByRole("dialog", { name: /Redis client|\.env/ });
    await expect(popover).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(popover).toHaveCount(0);

    // Reach Play in theater with Tab, open with Enter; focus moves into the dialog.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    const reachedTheater = await tabToSelector(page, "[data-theater-trigger]", 40);
    expect(reachedTheater).toBe(true);
    const theaterTrigger = page.getByRole("button", { name: "Play in theater" });
    await expect(theaterTrigger).toBeFocused();
    await page.keyboard.press("Enter");
    const overlay = page.getByRole("dialog", { name: "Theater mode" });
    await expect(overlay).toBeVisible();
    await expect(overlay.getByRole("button", { name: "Exit theater mode" })).toBeFocused();
    for (let index = 0; index < 10; index += 1) {
      await page.keyboard.press("Tab");
      const inside = await page.evaluate(() =>
        Boolean(document.activeElement?.closest('[role="dialog"][aria-label="Theater mode"]')),
      );
      expect(inside).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(overlay).toHaveCount(0);
    await expect(theaterTrigger).toBeFocused();

    // Pressing "f" types normally in the follow-up field instead of entering theater.
    const followUp = page.getByLabel("Ask a follow-up question");
    await followUp.focus();
    await page.keyboard.type("f");
    await expect(followUp).toHaveValue("f");
    await expect(overlay).toHaveCount(0);

    expect(errors).toEqual([]);
  });

  test("reduced motion keeps packets static and labeled during playback", async ({ page }) => {
    const errors = collectErrors(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await emptyHistory(page);
    await page.goto("/examples/redis");
    const flow = page.getByTestId("stage-flow");
    await expect(flow).toHaveAttribute("data-reduced-motion", "true");
    await expect(flow).toHaveAttribute("data-step", "1");

    await page.getByRole("button", { name: "Play", exact: true }).click();
    const packet = page.locator(".scene-packet.is-static").first();
    await expect(packet).toBeVisible({ timeout: 5000 });
    await page.getByRole("button", { name: "Pause", exact: true }).click();
    await expect(packet).toHaveClass(/is-static/);
    await expect(packet).toContainText("REDIS_URL");
    await expect(page.locator(".scene-node-card.status-active")).toHaveCount(2);
    const boxBefore = await packet.boundingBox();
    expect(boxBefore).not.toBeNull();
    await page.waitForTimeout(280);
    const boxAfter = await packet.boundingBox();
    expect(boxAfter).not.toBeNull();
    expect(Math.abs((boxAfter?.x ?? 0) - (boxBefore?.x ?? 0))).toBeLessThan(0.6);
    expect(Math.abs((boxAfter?.y ?? 0) - (boxBefore?.y ?? 0))).toBeLessThan(0.6);

    await page.getByRole("button", { name: "Next step" }).click();
    await expect(flow).toHaveAttribute("data-step", "2");
    expect(errors).toEqual([]);
  });
});

test.describe("mobile read-along layout", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("stacks stage, chapter chips and reader in order with no horizontal overflow, and theater stays usable", async ({ page }) => {
    const errors = collectErrors(page);
    await emptyHistory(page);
    await page.goto("/examples/websocket");
    const flow = page.getByTestId("stage-flow");
    await expect(flow).toBeVisible();
    await expect(flow).toHaveAttribute("data-needs-explore", "true");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("WebSocket");

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);

    const stageBox = await page.getByTestId("pinned-stage").boundingBox();
    const railBox = await page.getByTestId("chapter-rail").boundingBox();
    const readerBox = await page.locator(".lesson-reader").boundingBox();
    expect(stageBox).not.toBeNull();
    expect(railBox).not.toBeNull();
    expect(readerBox).not.toBeNull();
    expect(stageBox!.y).toBeLessThan(railBox!.y);
    expect(railBox!.y).toBeLessThan(readerBox!.y);
    expect(stageBox!.width).toBeLessThanOrEqual(390);

    const rail = page.getByTestId("chapter-rail");
    await expect(rail.getByRole("link")).toHaveCount(5);
    const railScrolls = await rail.locator(".rail-list").evaluate((element) => ({
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
    }));
    expect(railScrolls.scrollWidth).toBeGreaterThan(railScrolls.clientWidth);

    await page.getByRole("button", { name: "Play in theater" }).click();
    const overlay = page.getByRole("dialog", { name: "Theater mode" });
    await expect(overlay).toBeVisible();
    await expect(page.getByTestId("stage-flow")).toHaveCount(1);
    await expect(overlay.getByRole("button", { name: "Exit theater mode" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(overlay).toHaveCount(0);
    await expect(flow).toBeVisible();

    expect(errors).toEqual([]);
  });
});
