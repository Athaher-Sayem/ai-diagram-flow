import {
  clamp01,
  geometryControlPoints,
  unionBounds,
  type Bounds,
  type Point,
} from "@/lib/scene/geometry";
import type { PositionedScene } from "@/lib/scene/layout";
import { getStepPackets } from "@/lib/scene/schema";

export type Viewport = { x: number; y: number; zoom: number };
export type ContainerSize = { width: number; height: number };

export type FitViewportOptions = {
  padding?: number;
  bottomInset?: number;
  minZoom?: number;
  maxZoom?: number;
};

const DEFAULT_PADDING = 36;
const DEFAULT_MIN_ZOOM = 0.35;
const DEFAULT_MAX_ZOOM = 1.12;

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Bounds the camera should frame for a step: its active blocks plus the full
 * curve of any packet-carrying edges, including arch control points.
 */
export function getStepCameraBounds(
  layout: PositionedScene,
  stepIndex: number,
): Bounds | null {
  const step = layout.scene.steps[stepIndex];
  if (!step) return null;

  const nodesById = new Map(layout.nodes.map((node) => [node.id, node]));
  const edgesById = new Map(layout.edges.map((edge) => [edge.id, edge]));
  const rects: Bounds[] = [];

  for (const nodeId of step.activeNodes) {
    const node = nodesById.get(nodeId);
    if (!node) continue;
    rects.push({
      x: node.position.x,
      y: node.position.y,
      width: node.width,
      height: node.height,
    });
  }

  for (const packet of getStepPackets(step)) {
    const edge = edgesById.get(packet.edge);
    if (!edge) continue;
    for (const point of geometryControlPoints(edge.geometry)) {
      rects.push(pointRect(point));
    }
  }

  if (rects.length === 0) return null;
  return unionBounds(rects);
}

function pointRect(point: Point): Bounds {
  return { x: point.x, y: point.y, width: 0, height: 0 };
}

/**
 * Computes a React Flow viewport that fits `bounds` inside the container,
 * leaving room for padding and (optionally) a visual card at the bottom.
 */
export function fitBoundsToViewport(
  bounds: Bounds,
  container: ContainerSize,
  options: FitViewportOptions = {},
): Viewport {
  const padding = options.padding ?? DEFAULT_PADDING;
  const bottomInset = options.bottomInset ?? 0;
  const minZoom = options.minZoom ?? DEFAULT_MIN_ZOOM;
  const maxZoom = options.maxZoom ?? DEFAULT_MAX_ZOOM;

  const usableWidth = Math.max(1, container.width);
  const usableHeight = Math.max(1, container.height - bottomInset);
  const availableWidth = Math.max(1, usableWidth - padding * 2);
  const availableHeight = Math.max(1, usableHeight - padding * 2);

  const zoomByWidth = bounds.width > 0 ? availableWidth / bounds.width : Number.POSITIVE_INFINITY;
  const zoomByHeight = bounds.height > 0 ? availableHeight / bounds.height : Number.POSITIVE_INFINITY;
  const rawZoom = Math.min(zoomByWidth, zoomByHeight);
  const zoom = clampNumber(
    Number.isFinite(rawZoom) ? rawZoom : maxZoom,
    minZoom,
    maxZoom,
  );

  const centerX = bounds.x + bounds.width / 2;
  const centerY = bounds.y + bounds.height / 2;

  return {
    x: usableWidth / 2 - centerX * zoom,
    y: usableHeight / 2 - centerY * zoom,
    zoom,
  };
}

export function interpolateViewport(
  from: Viewport,
  to: Viewport,
  progress: number,
): Viewport {
  const t = clamp01(progress);
  return {
    x: from.x + (to.x - from.x) * t,
    y: from.y + (to.y - from.y) * t,
    zoom: from.zoom + (to.zoom - from.zoom) * t,
  };
}

export function easeOutCubic(progress: number): number {
  const t = clamp01(progress);
  return 1 - (1 - t) ** 3;
}
