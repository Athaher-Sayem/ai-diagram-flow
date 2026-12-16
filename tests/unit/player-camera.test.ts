import { describe, expect, it } from "vitest";
import {
  easeOutCubic,
  fitBoundsToViewport,
  getStepCameraBounds,
  interpolateViewport,
} from "@/lib/player/camera";
import { geometryControlPoints, type Bounds } from "@/lib/scene/geometry";
import { layoutScene } from "@/lib/scene/layout";
import { makeValidScene } from "../fixtures/scenes";

function union(points: { x: number; y: number }[]): Bounds {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return { x: minX, y: minY, width: Math.max(...xs) - minX, height: Math.max(...ys) - minY };
}

describe("camera helpers", () => {
  it("includes active blocks and the curved packet path in a step's camera bounds", async () => {
    const scene = makeValidScene();
    scene.template = "sequence";
    const layout = await layoutScene(scene);

    const bounds = getStepCameraBounds(layout, 0)!;
    expect(bounds).not.toBeNull();
    const api = layout.nodes.find((node) => node.id === "api")!;
    const worker = layout.nodes.find((node) => node.id === "worker")!;
    const edge = layout.edges.find((item) => item.id === "api-worker")!;
    const controls = geometryControlPoints(edge.geometry);
    const expected = union([
      { x: api.position.x, y: api.position.y },
      { x: api.position.x + api.width, y: api.position.y + api.height },
      { x: worker.position.x, y: worker.position.y },
      { x: worker.position.x + worker.width, y: worker.position.y + worker.height },
      ...controls,
    ]);

    expect(bounds.x).toBeCloseTo(expected.x);
    expect(bounds.y).toBeCloseTo(expected.y);
    expect(bounds.width).toBeCloseTo(expected.width);
    expect(bounds.height).toBeCloseTo(expected.height);
    // The arch rises above the row of blocks, so the camera must include it.
    expect(bounds.y).toBeLessThan(api.position.y);
  });

  it("ignores blocks that are not active in the step", async () => {
    const layout = await layoutScene(makeValidScene());
    const step2 = getStepCameraBounds(layout, 1)!;
    const step3 = getStepCameraBounds(layout, 2)!;
    const api = layout.nodes.find((node) => node.id === "api")!;

    expect(step2.x).toBeGreaterThan(api.position.x);
    expect(step3.x).toBeGreaterThan(api.position.x);
  });

  it("fits bounds to a container with padding and reserves a bottom inset for visual cards", () => {
    const bounds: Bounds = { x: 100, y: 50, width: 800, height: 400 };
    const fitted = fitBoundsToViewport(bounds, { width: 1000, height: 600 }, {
      padding: 50,
      bottomInset: 0,
      minZoom: 0.1,
      maxZoom: 2,
    });

    expect(fitted.zoom).toBeCloseTo(1.125);
    expect(fitted.x + (bounds.x + bounds.width / 2) * fitted.zoom).toBeCloseTo(500);
    expect(fitted.y + (bounds.y + bounds.height / 2) * fitted.zoom).toBeCloseTo(300);

    const withCard = fitBoundsToViewport(bounds, { width: 1000, height: 600 }, {
      padding: 50,
      bottomInset: 200,
      minZoom: 0.1,
      maxZoom: 2,
    });
    expect(withCard.zoom).toBeCloseTo(0.75);
    // Centered in the usable 400px-tall area above the card.
    expect(withCard.y + (bounds.y + bounds.height / 2) * withCard.zoom).toBeCloseTo(200);
  });

  it("clamps zoom for tiny and huge bounds and handles zero-sized bounds", () => {
    const tiny = fitBoundsToViewport({ x: 0, y: 0, width: 1, height: 1 }, { width: 800, height: 500 });
    expect(tiny.zoom).toBeLessThanOrEqual(1.12);
    expect(tiny.zoom).toBeGreaterThan(0);

    const huge = fitBoundsToViewport({ x: 0, y: 0, width: 50_000, height: 50_000 }, { width: 800, height: 500 });
    expect(huge.zoom).toBeGreaterThanOrEqual(0.35);

    const singlePoint = fitBoundsToViewport({ x: 10, y: 20, width: 0, height: 0 }, { width: 800, height: 500 });
    expect(Number.isFinite(singlePoint.x)).toBe(true);
    expect(Number.isFinite(singlePoint.y)).toBe(true);
    expect(singlePoint.zoom).toBeCloseTo(1.12);
  });

  it("interpolates viewports and eases the camera move", () => {
    const from = { x: 0, y: 0, zoom: 0.5 };
    const to = { x: 100, y: -40, zoom: 1.1 };
    expect(interpolateViewport(from, to, 0)).toEqual(from);
    expect(interpolateViewport(from, to, 1)).toEqual(to);
    expect(interpolateViewport(from, to, 0.5)).toEqual({ x: 50, y: -20, zoom: 0.8 });
    expect(interpolateViewport(from, to, 2)).toEqual(to);

    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(0.5)).toBeCloseTo(0.875);
    expect(easeOutCubic(1)).toBe(1);
  });
});
