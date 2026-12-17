import { expect, test, type Page } from "@playwright/test";
import { collectErrors, emptyHistory } from "./helpers";

async function openRedisLesson(page: Page) {
  await emptyHistory(page);
  await page.goto("/examples/redis");
  const flow = page.getByTestId("stage-flow");
  await expect(flow).toBeVisible();
  await expect(flow).toHaveAttribute("data-step", "1");
  // Wait for the resize observer to compute the real camera before reading zoom.
  await expect.poll(async () => Number(await flow.getAttribute("data-zoom"))).not.toBe(70);
}

async function viewportTransform(page: Page): Promise<string> {
  return page.locator(".react-flow__viewport").evaluate((element) => (element as HTMLElement).style.transform);
}

async function dragStage(page: Page, dx = -110, dy = 70) {
  const flow = page.getByTestId("stage-flow");
  const box = await flow.boundingBox();
  if (!box) throw new Error("Stage has no bounding box");
  const startX = box.x + box.width - 70;
  const startY = box.y + 64;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + dx, startY + dy, { steps: 8 });
  await page.mouse.up();
}

test.describe("movable blueprint stage", () => {
  test("drag pans into free view, steps keep free view, Recenter restores camera follow", async ({ page }) => {
    const errors = collectErrors(page);
    await openRedisLesson(page);
    const flow = page.getByTestId("stage-flow");
    const recenter = page.getByRole("button", { name: "Recenter diagram" });

    await expect(flow).toHaveAttribute("data-free-view", "false");
    await expect(recenter).toBeDisabled();
    const before = await viewportTransform(page);

    await dragStage(page);
    await expect(flow).toHaveAttribute("data-free-view", "true");
    await expect(recenter).toBeEnabled();
    const dragged = await viewportTransform(page);
    expect(dragged).not.toBe(before);

    // Stepping while in free view keeps the user's viewport.
    await page.getByRole("button", { name: "Next step" }).click();
    await expect(flow).toHaveAttribute("data-step", "2");
    await expect(flow).toHaveAttribute("data-free-view", "true");
    expect(await viewportTransform(page)).toBe(dragged);

    await recenter.click();
    await expect(flow).toHaveAttribute("data-free-view", "false");
    await expect(recenter).toBeDisabled();
    await expect
      .poll(async () => viewportTransform(page))
      .not.toBe(dragged);

    expect(errors).toEqual([]);
  });

  test("zoom buttons and Ctrl+wheel zoom while plain wheel does not; Play and R recenter", async ({ page }) => {
    const errors = collectErrors(page);
    await openRedisLesson(page);
    const flow = page.getByTestId("stage-flow");
    const zoomText = () => flow.getAttribute("data-zoom").then((value) => Number(value));
    const initialZoom = await zoomText();

    await page.getByRole("button", { name: "Zoom in diagram" }).click();
    await expect(flow).toHaveAttribute("data-free-view", "true");
    const zoomedIn = await zoomText();
    expect(zoomedIn).toBeGreaterThan(initialZoom);

    await page.getByRole("button", { name: "Zoom out diagram" }).click();
    const zoomedOut = await zoomText();
    expect(zoomedOut).toBeLessThan(zoomedIn);

    await page.getByRole("button", { name: "Recenter diagram" }).click();
    await expect(flow).toHaveAttribute("data-free-view", "false");
    await expect.poll(zoomText).toBe(initialZoom);

    // Plain wheel does nothing to the stage (page scroll stays free); Ctrl+wheel zooms.
    await flow.dispatchEvent("wheel", { deltaY: -240, ctrlKey: false });
    expect(await zoomText()).toBe(initialZoom);
    await expect(flow).toHaveAttribute("data-free-view", "false");

    await flow.dispatchEvent("wheel", { deltaY: -240, ctrlKey: true });
    await expect(flow).toHaveAttribute("data-free-view", "true");
    expect(await zoomText()).toBeGreaterThan(initialZoom);

    // Starting playback re-engages camera following.
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await expect(flow).toHaveAttribute("data-free-view", "false");
    await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Pause", exact: true }).click();

    // Dragging again and pressing "R" recenters.
    await dragStage(page);
    await expect(flow).toHaveAttribute("data-free-view", "true");
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("r");
    await expect(flow).toHaveAttribute("data-free-view", "false");

    expect(errors).toEqual([]);
  });
});

test.describe("mobile touch stage", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("requires Explore diagram before panning and restores page scrolling when done", async ({ page }) => {
    const errors = collectErrors(page);
    await openRedisLesson(page);
    const flow = page.getByTestId("stage-flow");
    const explore = page.getByRole("button", { name: "Explore diagram" });

    await expect(flow).toHaveAttribute("data-needs-explore", "true");
    await expect(explore).toBeVisible();
    await expect(explore).toHaveAttribute("aria-pressed", "false");
    const paneTouchAction = () =>
      page.locator(".react-flow__pane").evaluate((element) => getComputedStyle(element).touchAction);
    expect(await paneTouchAction()).toBe("pan-y");

    const before = await viewportTransform(page);
    await dragStage(page, -70, 50);
    expect(await viewportTransform(page)).toBe(before);
    await expect(flow).toHaveAttribute("data-free-view", "false");

    await explore.click();
    const doneExploring = page.getByRole("button", { name: "Done exploring" });
    await expect(doneExploring).toHaveAttribute("aria-pressed", "true");
    await expect(doneExploring).toHaveText("Done exploring");
    expect(await paneTouchAction()).not.toBe("pan-y");

    await dragStage(page, -70, 50);
    await expect(flow).toHaveAttribute("data-free-view", "true");
    expect(await viewportTransform(page)).not.toBe(before);

    await page.getByRole("button", { name: "Done exploring" }).click();
    await expect(page.getByRole("button", { name: "Explore diagram" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await page.getByRole("button", { name: "Recenter diagram" }).click();
    await expect(flow).toHaveAttribute("data-free-view", "false");
    expect(errors).toEqual([]);
  });
});
