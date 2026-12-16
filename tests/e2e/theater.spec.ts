import { expect, test, type Page } from "@playwright/test";

const REDIS_TITLE = "How Redis caching works behind the scenes";

async function openHome(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /see what happens behind the scenes/i })).toBeVisible();
}

async function openExample(
  page: Page,
  name: "Redis caching" | "WebSocket" | "How an AI model answers",
) {
  await openHome(page);
  await page.getByRole("button", { name: new RegExp(`Play the example: ${name}`, "i") }).click();
  await expect(page.getByTestId("stage-flow")).toBeVisible();
  await expect(page.getByTestId("player-session")).toBeVisible();
  await page.waitForTimeout(250);
}

async function pauseIfPlaying(page: Page) {
  const pause = page.getByRole("button", { name: "Pause", exact: true });
  if (await pause.isVisible().catch(() => false)) {
    await pause.click();
  }
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
}

/** Uses the real range input with the keyboard, so scrubbing follows user input. */
async function scrubToStep(page: Page, stepIndex: number) {
  await pauseIfPlaying(page);
  const slider = page.locator(".ts-range");
  await slider.focus();
  await slider.press("End");
  await slider.press("Home");
  for (let index = 0; index < stepIndex; index += 1) {
    await slider.press("ArrowRight");
  }
  const flow = page.getByTestId("stage-flow");
  await expect(flow).toHaveAttribute("data-step", String(stepIndex + 1));
  await expect(flow).toHaveAttribute("data-phase", "hold");
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
}

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  return errors;
}

test.describe("theater player with hand-built scenes", () => {
  test("Redis scene plays, pauses, steps, scrubs and reaches the recap", async ({ page }) => {
    const errors = collectErrors(page);

    await openHome(page);
    await expect(page.getByRole("button", { name: /play the example/i })).toHaveCount(3);
    await page.getByRole("button", { name: /play the example: redis caching/i }).click();

    const flow = page.getByTestId("stage-flow");
    await expect(flow).toBeVisible();
    await expect(page.getByRole("banner")).toBeInViewport();

    // Title shot.
    await expect(
      page.getByRole("heading", { level: 1, name: REDIS_TITLE }),
    ).toBeVisible();
    await expect(page.getByText(/12 steps · 7 blocks/i)).toBeVisible();
    await page.getByRole("button", { name: "Pause", exact: true }).click();
    await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
    await page.waitForTimeout(350);
    await expect(page.getByRole("heading", { level: 1, name: REDIS_TITLE })).toBeVisible();
    await expect(page.getByRole("button", { name: "Previous step" })).toBeDisabled();

    // Step 7 — cache miss, including the exact visual, active blocks and code highlights.
    await scrubToStep(page, 6);
    await expect(page.getByText("Step 7 of 12", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Cache miss" })).toBeVisible();
    const activeNodes = page.locator(".scene-node-card.status-active");
    await expect(activeNodes).toHaveCount(2);
    await expect(
      page.getByRole("button", { name: /^Redis, Cache\. Stores cached values with a TTL\./ }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /^Cache middleware, Middleware\. Checks Redis before the handler\./ }),
    ).toBeVisible();

    const visual = page.getByTestId("stage-visual");
    await expect(visual).toBeVisible();
    await expect(visual.getByRole("heading", { name: "Redis · cache:/products/42" })).toBeVisible();
    await expect(visual.getByText(/No value is stored for this key yet/i)).toBeVisible();

    await expect(page.locator(".code-line.is-highlighted")).toHaveCount(2);
    await expect(page.locator(".code-line.is-highlighted").first()).toContainText(
      "const cached = await redis.get(key);",
    );

    // Timeline tooltip shows step titles on hover.
    const track = page.locator(".timeline-track-wrap");
    const box = await track.boundingBox();
    expect(box).not.toBeNull();
    await track.hover({ position: { x: (box!.width * 2.5) / 12, y: box!.height / 2 } });
    await expect(page.getByRole("tooltip")).toContainText("3. Check password");
    await page.mouse.move(0, 0);
    await expect(page.getByRole("tooltip")).toHaveCount(0);

    // Stepping backward and forward while paused shows finished frames.
    await page.getByRole("button", { name: "Previous step" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Build the key" })).toBeVisible();
    await expect(page.getByTestId("stage-visual")).toContainText("Cache key card");
    await page.getByRole("button", { name: "Next step" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Cache miss" })).toBeVisible();

    // Play from the title: the packet travels, pause freezes it, and Next during
    // playback starts the next step from its beginning.
    await page.getByRole("button", { name: "Restart from the title shot" }).click();
    await expect(flow).toHaveAttribute("data-step", "1", { timeout: 6000 });
    const packet = page.locator(".scene-packet").first();
    await expect(packet).toBeVisible({ timeout: 4000 });
    await expect(packet).toContainText("REDIS_URL");
    await page.getByRole("button", { name: "Pause", exact: true }).click();
    await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
    const frozenPhase = await flow.getAttribute("data-phase");
    await page.waitForTimeout(350);
    await expect(flow).toHaveAttribute("data-phase", frozenPhase ?? "");
    await expect(page.locator(".scene-packet").first()).toBeVisible();

    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.getByRole("button", { name: "Next step" }).click();
    await expect(flow).toHaveAttribute("data-step", "2");
    await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
    await expect(page.getByText("Step 2 of 12", { exact: true }).first()).toBeVisible();
    await page.getByRole("button", { name: "Pause", exact: true }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Open connection" })).toBeVisible();

    // Speed control is real and persists.
    const speed = page.getByRole("button", { name: /Playback speed/i });
    await speed.click();
    await expect(speed).toHaveText("1.5x");
    await speed.click();
    await expect(speed).toHaveText("2x");

    // Recap after the last step.
    await scrubToStep(page, 11);
    await expect(page.getByRole("heading", { level: 2, name: "Redis is down" })).toBeVisible();
    await page.getByRole("button", { name: "Next step" }).click();
    await expect(flow).toHaveAttribute("data-finished", "true");
    await expect(page.getByRole("heading", { name: /that's the whole trip/i })).toBeVisible();
    await expect(page.getByRole("button", { name: "Replay scene" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Next step" })).toBeDisabled();

    await page.getByRole("button", { name: "Replay scene" }).click();
    await expect(page.getByRole("heading", { level: 1, name: REDIS_TITLE })).toBeVisible();
    await pauseIfPlaying(page);

    expect(errors).toEqual([]);
  });

  test("WebSocket scene shows frames, a failed connection and recovery", async ({ page }) => {
    const errors = collectErrors(page);
    await openExample(page, "WebSocket");
    await expect(page.getByRole("heading", { level: 1, name: "How a WebSocket connection works" })).toBeVisible();

    await scrubToStep(page, 3);
    await expect(page.getByRole("heading", { level: 2, name: "Frames flow both ways" })).toBeVisible();
    const frameVisual = page.getByTestId("stage-visual");
    await expect(frameVisual.getByRole("heading", { name: "A text frame · example" })).toBeVisible();
    await expect(frameVisual).toContainText("0x1 — text");
    const active = page.locator(".scene-node-card.status-active");
    await expect(active).toHaveCount(2);
    await expect(active.filter({ hasText: "Browser" })).toBeVisible();
    await expect(active.filter({ hasText: "WebSocket server" })).toBeVisible();

    await scrubToStep(page, 5);
    await expect(page.getByRole("heading", { level: 2, name: "The connection drops" })).toBeVisible();
    const failedNodes = page.locator(".scene-node-card.status-failed");
    await expect(failedNodes).toHaveCount(1);
    await expect(failedNodes).toContainText("Open connection");
    await expect(page.locator(".scene-edge-failure")).toContainText("connection lost");
    await expect(page.locator(".code-line.is-highlighted")).toContainText("scheduleReconnect();");

    await scrubToStep(page, 6);
    await expect(page.getByRole("heading", { level: 2, name: "The browser reconnects" })).toBeVisible();
    await expect(page.locator(".scene-node-card.status-failed")).toHaveCount(0);
    await expect(page.getByTestId("stage-visual")).toContainText("Reconnect · example");

    expect(errors).toEqual([]);
  });

  test("AI scene shows tokens, heatmap, probabilities, line chart and comparison", async ({ page }) => {
    const errors = collectErrors(page);
    await openExample(page, "How an AI model answers");

    await scrubToStep(page, 1);
    await expect(page.getByTestId("stage-visual")).toContainText("Tokens · example");

    await scrubToStep(page, 4);
    await expect(page.getByRole("heading", { level: 2, name: "Attention shares context" })).toBeVisible();
    const heatmap = page.locator(".visual-heatmap");
    await expect(heatmap).toBeVisible();
    await expect(heatmap.locator("td")).toHaveCount(16);
    await expect(heatmap).toContainText("0.35");
    await expect(page.getByTestId("stage-visual")).toContainText("Illustrative weights");

    await scrubToStep(page, 6);
    await expect(page.getByRole("heading", { level: 2, name: "Choose one token" })).toBeVisible();
    const chosen = page.locator(".prob-item.is-chosen");
    await expect(chosen).toHaveCount(1);
    await expect(chosen).toContainText("Because");
    await expect(chosen).toContainText("42%");

    await scrubToStep(page, 10);
    await expect(page.getByRole("heading", { level: 2, name: "Training reduces the loss" })).toBeVisible();
    await expect(page.locator(".line-chart svg")).toBeVisible();
    await expect(page.getByTestId("stage-visual")).toContainText("Training loss · illustrative");

    await scrubToStep(page, 11);
    await expect(page.getByRole("heading", { level: 2, name: "Two loops, one model" })).toBeVisible();
    await expect(page.locator(".scene-node-card")).toHaveCount(8);
    await expect(page.locator(".scene-node-card.status-active")).toHaveCount(3);
    const comparison = page.getByTestId("stage-visual");
    await expect(comparison.getByRole("heading", { name: "Training vs. answering" })).toBeVisible();
    await expect(comparison.getByRole("columnheader", { name: "Training" })).toBeVisible();
    await expect(comparison.getByRole("columnheader", { name: "Answering" })).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("clicking a node pauses, explains it, and closing keeps the lesson paused", async ({ page }) => {
    const errors = collectErrors(page);
    await openExample(page, "Redis caching");
    const flow = page.getByTestId("stage-flow");

    // Wait for the first step to begin playing, then click its first block.
    await expect(flow).toHaveAttribute("data-step", "1", { timeout: 6000 });
    const envNode = page.locator(".scene-node-card").filter({ hasText: ".env" });
    await expect(envNode).toBeVisible({ timeout: 4000 });
    await envNode.click();

    const dialog = page.getByRole("dialog", { name: ".env" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Paused on a block");
    await expect(dialog).toContainText("Holds REDIS_URL");
    await expect(dialog).toContainText(/Playback is paused/i);
    await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();

    const frozenStep = await flow.getAttribute("data-step");
    const frozenPhase = await flow.getAttribute("data-phase");
    await page.waitForTimeout(450);
    await expect(flow).toHaveAttribute("data-step", frozenStep ?? "");
    await expect(flow).toHaveAttribute("data-phase", frozenPhase ?? "");

    await page.getByRole("button", { name: /close block explanation and keep paused/i }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();

    // Keyboard activation also works on a block.
    await page.locator(".scene-node-card").filter({ hasText: "Redis client" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: "Redis client" })).toBeVisible();
    await page.getByRole("button", { name: /close block explanation and keep paused/i }).click();

    await page.getByRole("button", { name: "Play", exact: true }).click();
    await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Pause", exact: true }).click();

    expect(errors).toEqual([]);
  });

  test("mobile layout stacks in the right order, switches tabs and never overflows", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const errors = collectErrors(page);
    await openExample(page, "Redis caching");
    await scrubToStep(page, 6);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);

    const order = await page.evaluate(() => {
      const box = (selector: string) => {
        const element = document.querySelector(selector);
        if (!element) return null;
        const rect = element.getBoundingClientRect();
        return { top: rect.top + window.scrollY, bottom: rect.bottom + window.scrollY };
      };
      return {
        search: box("header form"),
        stage: box(".stage-panel"),
        transport: box(".transport-panel"),
        inspector: box(".inspector-panel"),
        answer: box("#written-answer"),
      };
    });
    expect(order.search).not.toBeNull();
    expect(order.stage).not.toBeNull();
    expect(order.transport).not.toBeNull();
    expect(order.inspector).not.toBeNull();
    expect(order.answer).not.toBeNull();
    expect(order.search!.top).toBeLessThan(order.stage!.top);
    expect(order.stage!.bottom).toBeLessThanOrEqual(order.transport!.top + 1);
    expect(order.transport!.bottom).toBeLessThanOrEqual(order.inspector!.top + 1);
    expect(order.inspector!.bottom).toBeLessThanOrEqual(order.answer!.top + 1);

    const whyTab = page.getByRole("tab", { name: "Why this step" });
    const codeTab = page.getByRole("tab", { name: "Code" });
    await expect(whyTab).toBeVisible();
    await expect(whyTab).toHaveAttribute("aria-selected", "true");
    await codeTab.click();
    await expect(codeTab).toHaveAttribute("aria-selected", "true");
    const codePanel = page.getByRole("tabpanel", { name: "Code" });
    await expect(codePanel).toBeVisible();
    await expect(codePanel.locator(".code-line.is-highlighted")).toHaveCount(2);
    await expect(page.getByRole("tabpanel", { name: "Why this step" })).toBeHidden();

    await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /Playback speed/i })).toBeVisible();
    await expect(page.getByTestId("stage-visual")).toBeVisible();

    expect(errors).toEqual([]);
  });
});
