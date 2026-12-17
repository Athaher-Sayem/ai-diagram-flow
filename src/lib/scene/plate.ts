import type { PositionedScene } from "@/lib/scene/layout";
import { getStepPackets, type NodeKind } from "@/lib/scene/schema";

export type PlateNode = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
  role: string;
  kind: NodeKind;
  active: boolean;
  failed: boolean;
};

export type PlateEdge = {
  id: string;
  path: string;
  label: string | null;
  labelX: number;
  labelY: number;
  active: boolean;
  failed: boolean;
};

export type PlateModel = {
  viewBox: { x: number; y: number; width: number; height: number };
  nodes: PlateNode[];
  edges: PlateEdge[];
};

/** Builds a static, deterministic blueprint-plate model from a positioned scene. */
export function buildPlateModel(
  positioned: PositionedScene,
  options: { activeStepIndex?: number } = {},
): PlateModel {
  const steps = positioned.scene.steps;
  const index =
    options.activeStepIndex === undefined
      ? -1
      : Math.max(0, Math.min(steps.length - 1, Math.round(options.activeStepIndex)));
  const activeStep = index >= 0 ? steps[index] : undefined;
  const activeNodes = new Set(activeStep?.activeNodes ?? []);
  const failedNodes = new Set(activeStep?.failedNodes ?? []);
  const activeEdges = new Set(activeStep ? getStepPackets(activeStep).map((packet) => packet.edge) : []);
  const failedEdges = new Set(activeStep?.failedEdges ?? []);

  const bounds = positioned.bounds;
  const width = bounds.width > 0 ? bounds.width : 640;
  const height = bounds.height > 0 ? bounds.height : 360;

  return {
    viewBox: {
      x: (bounds.width > 0 ? bounds.x : 0) - 28,
      y: (bounds.width > 0 ? bounds.y : 0) - 28,
      width: width + 56,
      height: height + 56,
    },
    nodes: positioned.nodes.map((node) => ({
      id: node.id,
      x: node.position.x,
      y: node.position.y,
      width: node.width,
      height: node.height,
      label: node.label,
      role: node.role,
      kind: node.kind,
      active: activeNodes.has(node.id),
      failed: failedNodes.has(node.id),
    })),
    edges: positioned.edges.map((edge) => ({
      id: edge.id,
      path: edge.path,
      label: edge.label ?? null,
      labelX: edge.labelPoint.x,
      labelY: edge.labelPoint.y,
      active: activeEdges.has(edge.id),
      failed: failedEdges.has(edge.id),
    })),
  };
}
