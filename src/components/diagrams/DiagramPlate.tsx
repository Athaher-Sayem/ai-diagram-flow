import type { PositionedScene } from "@/lib/scene/layout";
import { buildPlateModel } from "@/lib/scene/plate";

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

export type DiagramPlateProps = {
  positioned: PositionedScene;
  activeStepIndex?: number;
  className?: string;
  title?: string;
};

/**
 * Static editorial blueprint plate used on the landing page and example
 * covers. Pure SVG from positioned scene data — no React Flow or player bundle.
 */
export function DiagramPlate({
  positioned,
  activeStepIndex,
  className,
  title,
}: DiagramPlateProps) {
  const model = buildPlateModel(positioned, { activeStepIndex });
  const label = title ?? positioned.scene.title;
  const vb = model.viewBox;

  return (
    <div className={`diagram-plate ${className ?? ""}`.trim()}>
      <svg
        viewBox={`${vb.x} ${vb.y} ${vb.width} ${vb.height}`}
        role="img"
        aria-label={`${label} diagram`}
        preserveAspectRatio="xMidYMid meet"
      >
        <g className="plate-edges" aria-hidden="true">
          {model.edges.map((edge) => (
            <g
              key={edge.id}
              className={`plate-edge ${edge.active ? "is-active" : ""} ${edge.failed ? "is-failed" : ""}`}
            >
              <path d={edge.path} fill="none" strokeLinecap="round" />
              {edge.label ? (
                <text x={edge.labelX} y={edge.labelY} textAnchor="middle" className="plate-edge-label">
                  {truncate(edge.label, 18)}
                </text>
              ) : null}
            </g>
          ))}
        </g>
        <g className="plate-nodes">
          {model.nodes.map((node) => (
            <g
              key={node.id}
              className={`plate-node ${node.active ? "is-active" : ""} ${node.failed ? "is-failed" : ""}`}
              transform={`translate(${node.x} ${node.y})`}
            >
              <rect width={node.width} height={node.height} rx={6} />
              <text x={14} y={26} className="plate-node-label">
                {truncate(node.label, 22)}
              </text>
              <text x={14} y={46} className="plate-node-role">
                {truncate(node.role, 30)}
              </text>
              <text x={14} y={Math.max(66, node.height - 12)} className="plate-node-kind">
                {node.kind}
              </text>
            </g>
          ))}
        </g>
      </svg>
    </div>
  );
}
