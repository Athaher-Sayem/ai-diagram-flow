import { describe, expect, it } from "vitest";
import {
  geometryToPath,
  midpointOnGeometry,
  pointOnGeometry,
  reverseGeometry,
  type PathGeometry,
} from "@/lib/scene/geometry";

describe("edge path geometry", () => {
  it("builds a polyline path and measures packets by distance travelled", () => {
    const geometry: PathGeometry = {
      kind: "polyline",
      points: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 50 },
      ],
    };
    expect(geometryToPath(geometry)).toBe("M 0 0 L 100 0 L 100 50");
    expect(pointOnGeometry(geometry, 0)).toEqual({ x: 0, y: 0 });
    expect(pointOnGeometry(geometry, 0.25)).toEqual({ x: 37.5, y: 0 });
    // Total length is 150: half of the path is 75px along the first segment.
    expect(pointOnGeometry(geometry, 0.5)).toEqual({ x: 75, y: 0 });
    expect(pointOnGeometry(geometry, 5 / 6)).toEqual({ x: 100, y: 25 });
    expect(pointOnGeometry(geometry, 1)).toEqual({ x: 100, y: 50 });
    expect(pointOnGeometry(geometry, -1)).toEqual({ x: 0, y: 0 });
    expect(pointOnGeometry(geometry, 2)).toEqual({ x: 100, y: 50 });
  });

  it("handles a degenerate zero-length polyline without NaN", () => {
    const geometry: PathGeometry = {
      kind: "polyline",
      points: [
        { x: 10, y: 20 },
        { x: 10, y: 20 },
      ],
    };
    expect(pointOnGeometry(geometry, 0.5)).toEqual({ x: 10, y: 20 });
  });

  it("evaluates quadratic arcs and puts labels at the apex", () => {
    const geometry: PathGeometry = {
      kind: "quadratic",
      start: { x: 0, y: 0 },
      control: { x: 50, y: 100 },
      end: { x: 100, y: 0 },
    };
    expect(geometryToPath(geometry)).toBe("M 0 0 Q 50 100 100 0");
    expect(midpointOnGeometry(geometry)).toEqual({ x: 50, y: 50 });
    expect(pointOnGeometry(geometry, 0.25)).toEqual({ x: 25, y: 37.5 });
  });

  it("evaluates cubic arcs and reverses them for the opposite direction", () => {
    const geometry: PathGeometry = {
      kind: "cubic",
      start: { x: 0, y: 0 },
      control1: { x: 10, y: 100 },
      control2: { x: 90, y: 100 },
      end: { x: 100, y: 0 },
    };
    expect(geometryToPath(geometry)).toBe("M 0 0 C 10 100 90 100 100 0");
    const reversed = reverseGeometry(geometry);
    expect(reversed).toEqual({
      kind: "cubic",
      start: { x: 100, y: 0 },
      control1: { x: 90, y: 100 },
      control2: { x: 10, y: 100 },
      end: { x: 0, y: 0 },
    });
    expect(pointOnGeometry(reversed, 0.3)).toEqual(pointOnGeometry(geometry, 0.7));
    expect(midpointOnGeometry(reversed)).toEqual(midpointOnGeometry(geometry));
  });

  it("reverses polylines and quadratic arcs without changing the curve", () => {
    const polyline: PathGeometry = {
      kind: "polyline",
      points: [
        { x: 0, y: 0 },
        { x: 20, y: 0 },
        { x: 20, y: 30 },
      ],
    };
    expect(reverseGeometry(polyline)).toEqual({
      kind: "polyline",
      points: [
        { x: 20, y: 30 },
        { x: 20, y: 0 },
        { x: 0, y: 0 },
      ],
    });
    expect(pointOnGeometry(reverseGeometry(polyline), 0.25)).toEqual(
      pointOnGeometry(polyline, 0.75),
    );

    const quadratic: PathGeometry = {
      kind: "quadratic",
      start: { x: 0, y: 0 },
      control: { x: 50, y: 100 },
      end: { x: 100, y: 0 },
    };
    expect(reverseGeometry(quadratic)).toEqual({
      kind: "quadratic",
      start: { x: 100, y: 0 },
      control: { x: 50, y: 100 },
      end: { x: 0, y: 0 },
    });
    expect(midpointOnGeometry(reverseGeometry(quadratic))).toEqual({ x: 50, y: 50 });
  });
});
