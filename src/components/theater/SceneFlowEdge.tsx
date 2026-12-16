"use client";

import { CircleAlert } from "lucide-react";
import { EdgeLabelRenderer, type Edge, type EdgeProps } from "@xyflow/react";
import type { EdgeVisual } from "@/lib/player/engine";
import { pointOnGeometry } from "@/lib/scene/geometry";
import type { PositionedEdge } from "@/lib/scene/layout";

export type SceneEdgeData = {
  edge: PositionedEdge;
  visual: EdgeVisual;
  reducedMotion: boolean;
};

export type SceneEdgeFlow = Edge<SceneEdgeData, "sceneEdge">;

const PACKET_HEX: Record<string, string> = {
  request: "#4CD6FF",
  response: "#FFB454",
  success: "#5BE3A9",
  error: "#FF6B7A",
};

const FAILED_HEX = "#FF6B7A";

function styleForEdge(visual: EdgeVisual): {
  stroke: string;
  marker: string;
  width: number;
  opacity: number;
  dashArray?: string;
  dashOffset?: number;
  pathLength?: number;
  filter?: string;
} {
  const packet = visual.activePacket;
  switch (visual.status) {
    case "entering":
      return {
        stroke: "#7C88AD",
        marker: "#7C88AD",
        width: 1.6,
        opacity: 1,
        dashArray: "1",
        dashOffset: 1 - visual.drawProgress,
        pathLength: 1,
      };
    case "waiting":
      return { stroke: "#929BBE", marker: "#929BBE", width: 1.1, opacity: 0.5 };
    case "active": {
      const color = PACKET_HEX[packet?.type ?? "request"] ?? PACKET_HEX.request;
      return {
        stroke: color,
        marker: color,
        width: 2.5,
        opacity: 1,
        filter: `drop-shadow(0 0 5px ${color})`,
      };
    }
    case "failed":
      return {
        stroke: FAILED_HEX,
        marker: FAILED_HEX,
        width: 2.1,
        opacity: 1,
        dashArray: "6 6",
        filter: "drop-shadow(0 0 5px rgba(255, 107, 122, 0.55))",
      };
    case "done":
    default:
      return { stroke: "#8C96B8", marker: "#8C96B8", width: 1.6, opacity: 0.65 };
  }
}

export function SceneFlowEdge({ id, data }: EdgeProps<SceneEdgeFlow>) {
  const payload = data as SceneEdgeData | undefined;
  if (!payload) return null;

  const { edge, visual, reducedMotion } = payload;
  if (!visual.visible || visual.status === "hidden") return null;

  const style = styleForEdge(visual);
  const packet = visual.activePacket;
  // With reduced motion the packet is shown as a still, labeled highlight at
  // the edge's midpoint instead of travelling along the path.
  const packetPoint = packet
    ? reducedMotion
      ? edge.labelPoint
      : pointOnGeometry(edge.geometry, packet.progress)
    : null;
  const markerId = `arrow-${id}`;

  const showFailure = visual.status === "failed" && !packet;
  const showStaticLabel = !packet && !showFailure && edge.labelVisible && Boolean(edge.label);

  return (
    <>
      <defs>
        <marker
          id={markerId}
          viewBox="0 0 10 10"
          refX="8.5"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 10 5 L 0 10 z" fill={style.marker} />
        </marker>
      </defs>

      <path
        d={edge.path}
        fill="none"
        stroke={style.stroke}
        strokeWidth={style.width}
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={style.opacity}
        strokeDasharray={style.dashArray}
        strokeDashoffset={style.dashOffset}
        pathLength={style.pathLength}
        markerEnd={visual.status === "entering" ? undefined : `url(#${markerId})`}
        style={style.filter ? { filter: style.filter } : undefined}
        className={`scene-edge-path status-${visual.status}`}
      />

      {showStaticLabel ? (
        <EdgeLabelRenderer>
          <div
            className={`scene-edge-label status-${visual.status}`}
            style={{
              transform: `translate(-50%, -50%) translate(${edge.labelPoint.x}px, ${edge.labelPoint.y}px)`,
            }}
          >
            {edge.label}
          </div>
        </EdgeLabelRenderer>
      ) : null}

      {packet && packetPoint ? (
        <EdgeLabelRenderer>
          <div
            className={`scene-packet packet-${packet.type} ${reducedMotion ? "is-static" : ""}`}
            style={{
              transform: `translate(-50%, -50%) translate(${packetPoint.x}px, ${packetPoint.y}px)`,
            }}
          >
            <span className="scene-packet-dot" aria-hidden="true" />
            {packet.label}
          </div>
        </EdgeLabelRenderer>
      ) : null}

      {showFailure ? (
        <EdgeLabelRenderer>
          <div
            className="scene-edge-failure"
            style={{
              transform: `translate(-50%, -50%) translate(${edge.labelPoint.x}px, ${edge.labelPoint.y}px)`,
            }}
          >
            <CircleAlert size={12} aria-hidden="true" />
            {visual.failureLabel ?? "Failed"}
          </div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
}
