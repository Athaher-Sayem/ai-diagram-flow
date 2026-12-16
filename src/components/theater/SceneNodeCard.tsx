"use client";

import { CircleAlert } from "lucide-react";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import type { KeyboardEvent } from "react";
import type { NodeVisual } from "@/lib/player/engine";
import type { PositionedNode } from "@/lib/scene/layout";
import { NODE_KIND_META } from "./nodeIcons";

export type SceneNodeData = {
  sceneNode: PositionedNode;
  visual: NodeVisual;
  onSelect: (nodeId: string) => void;
  interactive: boolean;
  reducedMotion: boolean;
};

export type SceneNodeFlow = Node<SceneNodeData, "sceneNode">;

export function SceneNodeCard({ data }: NodeProps<SceneNodeFlow>) {
  const payload = data as SceneNodeData | undefined;
  if (!payload) return null;

  const { sceneNode, visual, onSelect, interactive, reducedMotion } = payload;
  const { Icon, label: kindLabel } = NODE_KIND_META[sceneNode.kind];
  const pulseScale =
    !reducedMotion && visual.pulse !== null
      ? 1 + 0.06 * Math.sin(Math.PI * Math.min(1, Math.max(0, visual.pulse)))
      : 1;

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(sceneNode.id);
    }
  }

  return (
    <div
      className={`scene-node-card status-${visual.status} ${visual.failed ? "is-failed" : ""}`}
      style={{
        opacity: visual.opacity,
        transform: `scale(${(visual.scale * pulseScale).toFixed(4)})`,
      }}
      role="button"
      tabIndex={interactive ? 0 : -1}
      title={`${sceneNode.label} — ${sceneNode.role}`}
      onClick={(event) => {
        event.stopPropagation();
        onSelect(sceneNode.id);
      }}
      onKeyDown={handleKeyDown}
    >
      {/* React Flow needs source/target handles to connect custom edges. Our edges draw
          their own paths from precomputed geometry, so these are visually hidden. */}
      <Handle
        type="source"
        position={Position.Top}
        isConnectable={false}
        style={{ opacity: 0, width: 1, height: 1, minWidth: 0, minHeight: 0, border: 0, pointerEvents: "none" }}
      />
      <Handle
        type="target"
        position={Position.Top}
        isConnectable={false}
        style={{ opacity: 0, width: 1, height: 1, minWidth: 0, minHeight: 0, border: 0, pointerEvents: "none" }}
      />
      <span className="scene-node-icon" aria-hidden="true">
        <Icon size={17} strokeWidth={1.8} />
      </span>
      <span className="scene-node-copy">
        <span className="scene-node-label">{sceneNode.label}</span>
        <span className="scene-node-role">{sceneNode.role}</span>
      </span>
      {visual.failed ? (
        <span className="scene-node-failed" aria-hidden="true">
          <CircleAlert size={15} />
        </span>
      ) : null}
      <span className="sr-only">
        {`, ${kindLabel}. ${visual.failed ? "Failed in this step." : "Select to pause and explain."}`}
      </span>
    </div>
  );
}
