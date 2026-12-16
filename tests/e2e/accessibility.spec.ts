import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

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

async function openExampleWithMouse(page: Page, name: string) {
  await page.goto("/");
  await page.getByRole("button", { name: new RegExp(`Play the example:[\\s\\S]*${name}`, "i") }).click();
  await expect(page.getByTestId("stage-flow")).toBeVisible();
}

test.describe("keyboard, theater mode, reduced motion and accessibility", () => {
  test("the whole player works with only the keyboard, including theater mode and focus trapping", async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto("/");

    // Reach an example card with Tab and open it with Enter.
    let focusedLabel = "";
    for (let step = 0; step < 12; step += 1) {
      await page.keyboard.press("Tab");
      focusedLabel = await page.evaluate(() => document.activeElement?.textContent ?? "");
      if (/play the example:/i.test(focusedLabel) && /redis caching/i.test(focusedLabel)) break;
    }
    expect(focusedLabel).toMatch(/play the example:/i);
    expect(focusedLabel).toMatch(/redis caching/i);
    await page.keyboard.press("Enter");

    const flow = page.getByTestId("stage-flow");
    await expect(flow).toBeVisible();
    // Focus falls back to the document after the card unmounts; shortcuts work.
    await page.keyboard.press("Space");
    await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();

    // Arrow keys move between steps; the first Right finishes the title shot.
    await page.keyboard.press("ArrowRight");
    await expect(flow).toHaveAttribute("data-step", "1");
    await page.keyboard.press("ArrowRight");
    await expect(flow).toHaveAttribute("data-step", "2");
    await page.keyboard.press("ArrowLeft");
    await expect(flow).toHaveAttribute("data-step", "1");
    await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();

    // Space plays again; Space pauses.
    await page.keyboard.press("Space");
    await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
    await page.keyboard.press("Space");
    await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();

    // F enters theater mode; the header is gone and focus stays trapped inside the dialog.
    await page.keyboard.press("f");
    await expect(page.locator(".phase-one-app")).toHaveClass(/theater-on/);
    const theater = page.getByRole("dialog", { name: "Theater mode" });
    await expect(theater).toBeVisible();
    await expect(page.getByRole("banner")).toBeHidden();
    await expect(page.getByRole("button", { name: "Exit theater mode" })).toBeVisible();

    await page.keyboard.press("Tab");
    for (let index = 0; index < 24; index += 1) {
      const insideDialog = await page.evaluate(
        () => Boolean(document.activeElement?.closest('[role="dialog"][aria-label="Theater mode"]')),
      );
      expect(insideDialog).toBe(true);
      await page.keyboard.press("Tab");
    }

    // Escape leaves theater mode and the page header returns.
    await page.keyboard.press("Escape");
    await expect(page.locator(".phase-one-app")).not.toHaveClass(/theater-on/);
    await expect(page.getByRole("banner")).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Theater mode" })).toHaveCount(0);

    // A block can be opened and closed with the keyboard, and Escape clears it.
    await pauseIfPlaying(page);
    const redisClient = page.locator(".scene-node-card").filter({ hasText: "Redis client" });
    await redisClient.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: "Redis client" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Redis client" })).toHaveCount(0);

    // Answer headings are real buttons reachable with the keyboard.
    const headingButton = page
      .locator(".answer-main")
      .getByRole("button", { name: /The second request is a cache hit/ });
    await headingButton.focus();
    await page.keyboard.press("Enter");
    await expect(flow).toHaveAttribute("data-step", "11");
    await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();

    // The "F" key types normally inside a text field instead of toggling theater mode.
    await page.getByLabel("Ask a follow-up question").focus();
    await page.keyboard.type("f");
    await expect(page.locator(".phase-one-app")).not.toHaveClass(/theater-on/);
    await expect(page.getByLabel("Ask a follow-up question")).toHaveValue("f");

    expect(errors).toEqual([]);
  });

  test("theater mode button works and exits with Esc, staying usable on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const errors = collectErrors(page);
    await openExampleWithMouse(page, "WebSocket");
    await pauseIfPlaying(page);

    const enter = page.getByRole("button", { name: "Enter theater fullscreen" });
    await enter.scrollIntoViewIfNeeded();
    await enter.click();
    await expect(page.locator(".phase-one-app")).toHaveClass(/theater-on/);
    await expect(page.getByRole("dialog", { name: "Theater mode" })).toBeVisible();
    await expect(page.getByRole("banner")).toBeHidden();
    await expect(page.getByTestId("stage-flow")).toBeVisible();

    // On mobile the theater layout scrolls inside the overlay and keeps controls reachable.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
    await expect(page.getByRole("button", { name: "Exit theater fullscreen" })).toBeVisible();

    await page.getByRole("button", { name: "Exit theater fullscreen" }).click();
    await expect(page.locator(".phase-one-app")).not.toHaveClass(/theater-on/);
    await expect(page.getByRole("banner")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("reduced motion keeps the story highlighted without moving packets or camera", async ({ page }) => {
    const errors = collectErrors(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openExampleWithMouse(page, "Redis caching");

    const flow = page.getByTestId("stage-flow");
    await expect(flow).toHaveAttribute("data-reduced-motion", "true");
    await expect(flow).toHaveAttribute("data-step", "1", { timeout: 6000 });

    // During the packet phase the label sits still at the edge midpoint and the active states glow.
    const packet = page.locator(".scene-packet").first();
    await expect(packet).toBeVisible({ timeout: 4000 });
    // Freeze the timeline inside the packet window so the measurement is deterministic.
    await page.getByRole("button", { name: "Pause", exact: true }).click();
    await expect(packet).toHaveClass(/is-static/);
    await expect(packet).toContainText("REDIS_URL");
    await expect(page.locator(".scene-node-card.status-active")).toHaveCount(2);
    await expect(flow).toHaveAttribute("data-phase", "packet");
    const boxBefore = await packet.boundingBox();
    expect(boxBefore).not.toBeNull();
    await page.waitForTimeout(260);
    const boxAfter = await packet.boundingBox();
    expect(boxAfter).not.toBeNull();
    expect(Math.abs((boxAfter?.x ?? 0) - (boxBefore?.x ?? 0))).toBeLessThan(0.6);
    expect(Math.abs((boxAfter?.y ?? 0) - (boxBefore?.y ?? 0))).toBeLessThan(0.6);

    // Stepping still works with reduced motion.
    await page.getByRole("button", { name: "Next step" }).click();
    await expect(flow).toHaveAttribute("data-step", "2");
    await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("automated accessibility audit finds no serious or critical violations", async ({ page }) => {
    test.slow();
    await page.goto("/");
    const home = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    const seriousHome = home.violations.filter((violation) =>
      ["critical", "serious"].includes(violation.impact ?? ""),
    );
    expect(seriousHome.map((violation) => `${violation.id}: ${violation.help}`)).toEqual([]);

    await openExampleWithMouse(page, "Redis caching");
    await pauseIfPlaying(page);
    const slider = page.locator(".ts-range");
    await slider.focus();
    await slider.press("End");
    await slider.press("Home");
    for (let index = 0; index < 6; index += 1) await slider.press("ArrowRight");
    await expect(page.getByTestId("stage-visual")).toBeVisible();

    const player = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    const seriousPlayer = player.violations.filter((violation) =>
      ["critical", "serious"].includes(violation.impact ?? ""),
    );
    expect(seriousPlayer.map((violation) => `${violation.id}: ${violation.help}`)).toEqual([]);
  });
});
