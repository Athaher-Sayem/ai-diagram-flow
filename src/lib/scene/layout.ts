import ELK from "elkjs/lib/elk.bundled.js";
import type { ElkExtendedEdge, ElkNode, ElkPoint } from "elkjs/lib/elk-api";
import {
  distance,
  expandBounds,
  geometryControlPoints,
  geometryToPath,
  midpointOnGeometry,
  reverseGeometry,
  roundPoint,
  unionBounds,
  type Bounds,
  type PathGeometry,
  type Point,
} from "./geometry";
import type { Scene, SceneEdge, SceneNode } from "./schema";

export const NODE_WIDTH = 208;
export const NODE_HEIGHT = 92;
export const LAYOUT_VERSION = 1;

export type PositionedNode = SceneNode & {
  position: Point;
  width: number;
  height: number;
};

export type PositionedEdge = SceneEdge & {
  path: string;
  geometry: PathGeometry;
  labelPoint: Point;
  /** Opposite-direction edges share one curve; only one shows the static label. */
  labelVisible: boolean;
};

export type PositionedScene = {
  scene: Scene;
  nodes: PositionedNode[];
  edges: PositionedEdge[];
  bounds: Bounds;
  layoutVersion: number;
};

export type LayoutOverride = {
  /** Top-left position of each node, keyed by node id. */
  positions: Record<string, Point>;
  /** Optional explicit curve per pair, keyed by any edge id in that pair. */
  routes?: Record<string, PathGeometry>;
};

type EdgePair = {
  key: string;
  primary: SceneEdge;
  edges: SceneEdge[];
};

export function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function groupPairs(edges: SceneEdge[]): EdgePair[] {
  const byKey = new Map<string, EdgePair>();
  const pairs: EdgePair[] = [];
  for (const edge of edges) {
    const key = pairKey(edge.from, edge.to);
    let pair = byKey.get(key);
    if (!pair) {
      pair = { key, primary: edge, edges: [] };
      byKey.set(key, pair);
      pairs.push(pair);
    }
    pair.edges.push(edge);
  }
  return pairs;
}

function nodeCenter(node: Pick<PositionedNode, "position" | "width" | "height">): Point {
  return {
    x: node.position.x + node.width / 2,
    y: node.position.y + node.height / 2,
  };
}

/** Intersection of the ray from a box centre toward `target` with the box border. */
function anchorToward(
  node: Pick<PositionedNode, "position" | "width" | "height">,
  target: Point,
): Point {
  const center = nodeCenter(node);
  const dx = target.x - center.x;
  const dy = target.y - center.y;
  if (dx === 0 && dy === 0) return center;
  const tx = dx === 0 ? Number.POSITIVE_INFINITY : node.width / 2 / Math.abs(dx);
  const ty = dy === 0 ? Number.POSITIVE_INFINITY : node.height / 2 / Math.abs(dy);
  const scale = Math.min(tx, ty);
  return { x: center.x + dx * scale, y: center.y + dy * scale };
}

function straightGeometry(
  from: PositionedNode,
  to: PositionedNode,
): PathGeometry {
  const fromCenter = nodeCenter(from);
  const toCenter = nodeCenter(to);
  return {
    kind: "polyline",
    points: [
      roundPoint(anchorToward(from, toCenter)),
      roundPoint(anchorToward(to, fromCenter)),
    ],
  };
}

function roundGeometry(geometry: PathGeometry): PathGeometry {
  switch (geometry.kind) {
    case "polyline":
      return { kind: "polyline", points: geometry.points.map((point) => roundPoint(point)) };
    case "quadratic":
      return {
        kind: "quadratic",
        start: roundPoint(geometry.start),
        control: roundPoint(geometry.control),
        end: roundPoint(geometry.end),
      };
    case "cubic":
      return {
        kind: "cubic",
        start: roundPoint(geometry.start),
        control1: roundPoint(geometry.control1),
        control2: roundPoint(geometry.control2),
        end: roundPoint(geometry.end),
      };
  }
}

function makeNodes(scene: Scene, positions: Map<string, Point>): PositionedNode[] {
  return scene.nodes.map((node) => {
    const position = positions.get(node.id);
    if (!position) throw new Error(`Missing position for node "${node.id}".`);
    return {
      ...node,
      position: roundPoint(position),
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
    };
  });
}

function assembleLayout(
  scene: Scene,
  nodes: PositionedNode[],
  pairs: EdgePair[],
  primaryGeometries: Map<string, PathGeometry>,
): PositionedScene {
  const nodesById = new Map(nodes.map((node) => [node.id, node]));
  const pairsByKey = new Map(pairs.map((pair) => [pair.key, pair]));

  const finalGeometry = new Map<string, PathGeometry>();
  for (const pair of pairs) {
    const from = nodesById.get(pair.primary.from);
    const to = nodesById.get(pair.primary.to);
    if (!from || !to) throw new Error(`Edge "${pair.primary.id}" references an unknown node.`);
    const geometry = primaryGeometries.get(pair.key) ?? straightGeometry(from, to);
    finalGeometry.set(pair.key, roundGeometry(geometry));
  }

  // Only one static label shows per pair so opposite arrows never overlap text.
  const labelEdgeByPair = new Map<string, string>();
  for (const pair of pairs) {
    const labelled = pair.edges.find((edge) => Boolean(edge.label));
    if (labelled) labelEdgeByPair.set(pair.key, labelled.id);
  }

  const edges: PositionedEdge[] = scene.edges.map((edge) => {
    const key = pairKey(edge.from, edge.to);
    const pair = pairsByKey.get(key);
    const primary = finalGeometry.get(key);
    if (!pair || !primary) throw new Error(`Missing geometry for edge "${edge.id}".`);
    const geometry =
      edge.from === pair.primary.from ? primary : reverseGeometry(primary);
    return {
      ...edge,
      geometry,
      path: geometryToPath(geometry),
      labelPoint: midpointOnGeometry(geometry),
      labelVisible: labelEdgeByPair.get(key) === edge.id,
    };
  });

  const nodeRects: Bounds[] = nodes.map((node) => ({
    x: node.position.x,
    y: node.position.y,
    width: node.width,
    height: node.height,
  }));
  const controlPoints: Point[] = [];
  for (const geometry of finalGeometry.values()) {
    controlPoints.push(...geometryControlPoints(geometry));
  }
  const bounds = expandBounds(unionBounds([...nodeRects, ...pointsAsRects(controlPoints)]), 24);

  return {
    scene,
    nodes,
    edges,
    bounds,
    layoutVersion: LAYOUT_VERSION,
  };
}

function pointsAsRects(points: Point[]): Bounds[] {
  return points.map((point) => ({ x: point.x, y: point.y, width: 0, height: 0 }));
}

function layoutManual(
  scene: Scene,
  pairs: EdgePair[],
  override: LayoutOverride,
): { positions: Map<string, Point>; geometries: Map<string, PathGeometry> } {
  const positions = new Map<string, Point>();
  for (const node of scene.nodes) {
    const position = override.positions[node.id];
    if (!position) throw new Error(`Missing manual position for node "${node.id}".`);
    positions.set(node.id, position);
  }

  const geometries = new Map<string, PathGeometry>();
  const routes = override.routes ?? {};
  for (const pair of pairs) {
    for (const edge of pair.edges) {
      const route = routes[edge.id];
      if (!route) continue;
      const primaryAligned = edge.from === pair.primary.from && edge.to === pair.primary.to;
      geometries.set(pair.key, primaryAligned ? route : reverseGeometry(route));
      break;
    }
  }
  return { positions, geometries };
}

/** Conversation-style scenes: participants in a row, messages arching above. */
function layoutSequence(
  scene: Scene,
  pairs: EdgePair[],
): { positions: Map<string, Point>; geometries: Map<string, PathGeometry> } {
  const gap = 96;
  const arcCount = Math.max(1, pairs.length);
  const rowY = 120 + 2 * (64 + 18 * (arcCount - 1));
  const positions = new Map<string, Point>();
  scene.nodes.forEach((node, index) => {
    positions.set(node.id, {
      x: 40 + index * (NODE_WIDTH + gap),
      y: rowY,
    });
  });

  const nodes = makeNodes(scene, positions);
  const nodesById = new Map(nodes.map((node) => [node.id, node]));
  const geometries = new Map<string, PathGeometry>();
  pairs.forEach((pair, index) => {
    const from = nodesById.get(pair.primary.from)!;
    const to = nodesById.get(pair.primary.to)!;
    const height = 64 + 18 * index;
    const start = { x: from.position.x + NODE_WIDTH / 2, y: rowY };
    const end = { x: to.position.x + NODE_WIDTH / 2, y: rowY };
    geometries.set(pair.key, {
      kind: "quadratic",
      start,
      control: { x: (start.x + end.x) / 2, y: rowY - 2 * height },
      end,
    });
  });
  return { positions, geometries };
}

/** Repeating scenes: blocks in a ring, arrows curving around the outside. */
function layoutLoop(
  scene: Scene,
  pairs: EdgePair[],
): { positions: Map<string, Point>; geometries: Map<string, PathGeometry> } {
  const count = scene.nodes.length;
  const radius = Math.max(230, (count * (NODE_WIDTH + 56)) / (2 * Math.PI) + 24);
  const extent = radius + NODE_WIDTH / 2 + 96;
  const cx = extent;
  const cy = extent;
  const positions = new Map<string, Point>();
  const angles = scene.nodes.map((_, index) => -Math.PI / 2 + (2 * Math.PI * index) / count);

  scene.nodes.forEach((node, index) => {
    const angle = angles[index];
    positions.set(node.id, {
      x: cx + radius * Math.cos(angle) - NODE_WIDTH / 2,
      y: cy + radius * Math.sin(angle) - NODE_HEIGHT / 2,
    });
  });

  const nodes = makeNodes(scene, positions);
  const nodesById = new Map(nodes.map((node) => [node.id, node]));
  const indexById = new Map(scene.nodes.map((node, index) => [node.id, index]));
  const geometries = new Map<string, PathGeometry>();
  const controlRadius = radius + 46;

  for (const pair of pairs) {
    const from = nodesById.get(pair.primary.from)!;
    const to = nodesById.get(pair.primary.to)!;
    const fromIndex = indexById.get(pair.primary.from)!;
    const toIndex = indexById.get(pair.primary.to)!;
    let deltaSteps = (toIndex - fromIndex + count) % count;
    if (deltaSteps === 0) deltaSteps = count;
    const delta = (deltaSteps / count) * 2 * Math.PI;
    const startAngle = angles[fromIndex];
    const control1Angle = startAngle + delta / 3;
    const control2Angle = startAngle + (2 * delta) / 3;
    const control1 = {
      x: cx + controlRadius * Math.cos(control1Angle),
      y: cy + controlRadius * Math.sin(control1Angle),
    };
    const control2 = {
      x: cx + controlRadius * Math.cos(control2Angle),
      y: cy + controlRadius * Math.sin(control2Angle),
    };
    geometries.set(pair.key, {
      kind: "cubic",
      start: anchorToward(from, control1),
      control1,
      control2,
      end: anchorToward(to, control2),
    });
  }
  return { positions, geometries };
}

function elkPointToPoint(point: ElkPoint): Point {
  return { x: point.x, y: point.y };
}

function geometryFromElkEdge(
  edge: ElkExtendedEdge | undefined,
  primary: SceneEdge,
  nodesById: Map<string, PositionedNode>,
): PathGeometry | null {
  const points: Point[] = [];
  for (const section of edge?.sections ?? []) {
    const segment = [
      section.startPoint,
      ...(section.bendPoints ?? []),
      section.endPoint,
    ].map(elkPointToPoint);
    for (const point of segment) {
      const last = points[points.length - 1];
      if (!last || distance(last, point) > 0.05) points.push(point);
    }
  }
  if (points.length < 2) return null;

  const from = nodesById.get(primary.from);
  const to = nodesById.get(primary.to);
  if (from && to) {
    const first = points[0];
    const last = points[points.length - 1];
    const fromCenter = nodeCenter(from);
    const toCenter = nodeCenter(to);
    const forward = distance(first, fromCenter) + distance(last, toCenter);
    const backward = distance(first, toCenter) + distance(last, fromCenter);
    if (backward < forward - 0.01) points.reverse();
  }

  return { kind: "polyline", points };
}

async function layoutWithElk(
  scene: Scene,
  pairs: EdgePair[],
): Promise<{ positions: Map<string, Point>; geometries: Map<string, PathGeometry> }> {
  const elk = new ELK();
  const direction = scene.template === "tree" ? "DOWN" : "RIGHT";
  const graph: ElkNode = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": direction,
      "elk.layered.spacing.nodeNodeBetweenLayers": scene.template === "tree" ? "76" : "92",
      "elk.spacing.nodeNode": "52",
      "elk.spacing.edgeNode": "28",
      "elk.spacing.edgeEdge": "20",
      "elk.edgeRouting": "ORTHOGONAL",
    },
    children: scene.nodes.map((node) => ({
      id: node.id,
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
    })),
    edges: pairs.map((pair) => ({
      id: pair.key,
      sources: [pair.primary.from],
      targets: [pair.primary.to],
    })),
  };

  const result = await elk.layout(graph);
  const resultNodes = new Map((result.children ?? []).map((child) => [child.id, child]));
  const positions = new Map<string, Point>();
  scene.nodes.forEach((node, index) => {
    const child = resultNodes.get(node.id);
    positions.set(node.id, {
      x: child?.x ?? index * (NODE_WIDTH + 80),
      y: child?.y ?? 0,
    });
  });

  const nodes = makeNodes(scene, positions);
  const nodesById = new Map(nodes.map((node) => [node.id, node]));
  const resultEdges = new Map((result.edges ?? []).map((edge) => [edge.id, edge]));
  const geometries = new Map<string, PathGeometry>();
  for (const pair of pairs) {
    const geometry = geometryFromElkEdge(resultEdges.get(pair.key), pair.primary, nodesById);
    if (geometry) geometries.set(pair.key, geometry);
  }
  return { positions, geometries };
}

/**
 * Lays out a scene once before playback. ELK handles layered flow graphs,
 * while sequence and loop templates use deterministic custom layouts.
 */
export async function layoutScene(
  scene: Scene,
  override?: LayoutOverride,
): Promise<PositionedScene> {
  const pairs = groupPairs(scene.edges);
  let result: { positions: Map<string, Point>; geometries: Map<string, PathGeometry> };

  if (override) {
    result = layoutManual(scene, pairs, override);
  } else if (scene.template === "sequence") {
    result = layoutSequence(scene, pairs);
  } else if (scene.template === "loop") {
    result = layoutLoop(scene, pairs);
  } else {
    result = await layoutWithElk(scene, pairs);
  }

  const nodes = makeNodes(scene, result.positions);
  return assembleLayout(scene, nodes, pairs, result.geometries);
}
