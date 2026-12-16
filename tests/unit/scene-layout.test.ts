import { describe, expect, it } from "vitest";
import {
  geometryToPath,
  midpointOnGeometry,
  pointOnGeometry,
  type PathGeometry,
} from "@/lib/scene/geometry";
import {
  LAYOUT_VERSION,
  NODE_HEIGHT,
  NODE_WIDTH,
  layoutScene,
  pairKey,
  type PositionedNode,
  type PositionedScene,
} from "@/lib/scene/layout";
import { TEMPLATES } from "@/lib/scene/schema";
import { makeValidScene } from "../fixtures/scenes";

function rect(node: PositionedNode) {
  return {
    x: node.position.x,
    y: node.position.y,
    width: node.width,
    height: node.height,
  };
}

function distanceToRect(point: { x: number; y: number }, box: { x: number; y: number; width: number; height: number }) {
  const dx = Math.max(box.x - point.x, 0, point.x - (box.x + box.width));
  const dy = Math.max(box.y - point.y, 0, point.y - (box.y + box.height));
  return Math.hypot(dx, dy);
}

function overlaps(a: ReturnType<typeof rect>, b: ReturnType<typeof rect>, gap = 0) {
  return (
    a.x < b.x + b.width + gap &&
    a.x + a.width + gap > b.x &&
    a.y < b.y + b.height + gap &&
    a.y + a.height + gap > b.y
  );
}

function expectReadableLayout(layout: PositionedScene) {
  expect(layout.layoutVersion).toBe(LAYOUT_VERSION);
  expect(layout.nodes).toHaveLength(layout.scene.nodes.length);
  expect(layout.edges).toHaveLength(layout.scene.edges.length);

  const byId = new Map(layout.nodes.map((node) => [node.id, node]));
  for (const node of layout.nodes) {
    expect(Number.isFinite(node.position.x)).toBe(true);
    expect(Number.isFinite(node.position.y)).toBe(true);
    expect(node.width).toBe(NODE_WIDTH);
    expect(node.height).toBe(NODE_HEIGHT);
    expect(node.position.x).toBeGreaterThanOrEqual(layout.bounds.x - 0.01);
    expect(node.position.y).toBeGreaterThanOrEqual(layout.bounds.y - 0.01);
    expect(node.position.x + node.width).toBeLessThanOrEqual(layout.bounds.x + layout.bounds.width + 0.01);
    expect(node.position.y + node.height).toBeLessThanOrEqual(layout.bounds.y + layout.bounds.height + 0.01);
  }

  for (let i = 0; i < layout.nodes.length; i += 1) {
    for (let j = i + 1; j < layout.nodes.length; j += 1) {
      expect(
        overlaps(rect(layout.nodes[i]), rect(layout.nodes[j]), 8),
        `${layout.nodes[i].id} overlaps ${layout.nodes[j].id}`,
      ).toBe(false);
    }
  }

  for (const edge of layout.edges) {
    expect(edge.path.length).toBeGreaterThan(0);
    expect(edge.path).toBe(geometryToPath(edge.geometry));
    expect(edge.labelPoint).toEqual(midpointOnGeometry(edge.geometry));
    expect(Number.isFinite(edge.labelPoint.x)).toBe(true);
    expect(Number.isFinite(edge.labelPoint.y)).toBe(true);

    const from = byId.get(edge.from);
    const to = byId.get(edge.to);
    expect(from).toBeDefined();
    expect(to).toBeDefined();
    expect(
      distanceToRect(pointOnGeometry(edge.geometry, 0), rect(from!)),
      `${edge.id} should start on ${edge.from}`,
    ).toBeLessThanOrEqual(8);
    expect(
      distanceToRect(pointOnGeometry(edge.geometry, 1), rect(to!)),
      `${edge.id} should end on ${edge.to}`,
    ).toBeLessThanOrEqual(8);
  }
}

describe("scene layout", () => {
  it.each(TEMPLATES)("lays out the %s template without overlapping blocks or dangling edges", async (template) => {
    const scene = makeValidScene();
    scene.template = template;
    const layout = await layoutScene(scene);
    expectReadableLayout(layout);
  });

  it("is deterministic for the same scene", async () => {
    const a = await layoutScene(makeValidScene());
    const b = await layoutScene(makeValidScene());
    expect(a.nodes.map((node) => [node.id, node.position])).toEqual(
      b.nodes.map((node) => [node.id, node.position]),
    );
    expect(a.edges.map((edge) => [edge.id, edge.path])).toEqual(
      b.edges.map((edge) => [edge.id, edge.path]),
    );
  });

  it("shares one curve for opposite-direction edges, reversed for the return path", async () => {
    const scene = makeValidScene();
    const layout = await layoutScene(scene);
    const forward = layout.edges.find((edge) => edge.id === "api-worker")!;
    const backward = layout.edges.find((edge) => edge.id === "worker-api")!;

    expect(pairKey("api", "worker")).toBe(pairKey("worker", "api"));
    expect(pointOnGeometry(backward.geometry, 0)).toEqual(pointOnGeometry(forward.geometry, 1));
    expect(pointOnGeometry(backward.geometry, 1)).toEqual(pointOnGeometry(forward.geometry, 0));

    // Static labels do not collide: only one edge in the pair shows its label.
    expect(forward.labelVisible).toBe(true);
    expect(backward.labelVisible).toBe(false);
  });

  it("uses a row with arches for conversation/sequence scenes", async () => {
    const scene = makeValidScene();
    scene.template = "sequence";
    const layout = await layoutScene(scene);
    const ys = new Set(layout.nodes.map((node) => node.position.y));
    expect(ys.size).toBe(1);
    const xs = layout.nodes.map((node) => node.position.x);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    expect(new Set(xs).size).toBe(layout.nodes.length);
    for (const edge of layout.edges) {
      expect(edge.geometry.kind).toBe("quadratic");
    }
  });

  it("places loop scenes around a ring", async () => {
    const scene = makeValidScene();
    scene.template = "loop";
    // A real loop uses a cycle of nodes; the fixture's edges still exercise the ring layout.
    const layout = await layoutScene(scene);
    const centerX = layout.nodes.reduce((sum, node) => sum + node.position.x + node.width / 2, 0) / layout.nodes.length;
    const centerY = layout.nodes.reduce((sum, node) => sum + node.position.y + node.height / 2, 0) / layout.nodes.length;
    const radii = layout.nodes.map((node) =>
      Math.hypot(node.position.x + node.width / 2 - centerX, node.position.y + node.height / 2 - centerY),
    );
    expect(Math.max(...radii) - Math.min(...radii)).toBeLessThan(0.5);
    for (const edge of layout.edges) {
      expect(edge.geometry.kind).toBe("cubic");
    }
  });

  it("supports manual positions and routes for curated storyboards", async () => {
    const scene = makeValidScene();
    scene.nodes = scene.nodes.slice(0, 2);
    scene.edges = scene.edges.slice(0, 2);
    const route: PathGeometry = {
      kind: "polyline",
      points: [
        { x: 250, y: 130 },
        { x: 330, y: 130 },
        { x: 330, y: 170 },
        { x: 420, y: 170 },
      ],
    };
    const layout = await layoutScene(scene, {
      positions: {
        api: { x: 40, y: 60 },
        worker: { x: 420, y: 140 },
      },
      routes: { "api-worker": route },
    });

    expect(layout.nodes.find((node) => node.id === "api")?.position).toEqual({ x: 40, y: 60 });
    const forward = layout.edges.find((edge) => edge.id === "api-worker")!;
    const backward = layout.edges.find((edge) => edge.id === "worker-api")!;
    expect(forward.geometry).toEqual(route);
    expect(forward.path).toBe("M 250 130 L 330 130 L 330 170 L 420 170");
    expect(backward.geometry).toEqual({
      kind: "polyline",
      points: [...route.points].reverse(),
    });
  });
});
