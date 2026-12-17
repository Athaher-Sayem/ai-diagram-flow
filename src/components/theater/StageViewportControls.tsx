"use client";

import { Hand, Maximize2, Minus, Plus } from "lucide-react";

export type StageViewportControlsProps = {
  zoomPercent: number;
  freeView: boolean;
  needsExploreToggle: boolean;
  exploreMode: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onRecenter: () => void;
  onToggleExplore: () => void;
};

/** Pan/zoom controls overlaid on the diagram stage. */
export function StageViewportControls({
  zoomPercent,
  freeView,
  needsExploreToggle,
  exploreMode,
  onZoomIn,
  onZoomOut,
  onRecenter,
  onToggleExplore,
}: StageViewportControlsProps) {
  return (
    <div
      className="stage-viewport-controls"
      data-testid="viewport-controls"
      role="group"
      aria-label="Diagram view controls"
    >
      <button
        type="button"
        className="stage-vp-btn"
        aria-label="Zoom out diagram"
        title="Zoom out diagram"
        onClick={onZoomOut}
      >
        <Minus size={15} aria-hidden="true" />
      </button>
      <span className="stage-vp-zoom" data-testid="viewport-zoom" aria-label={`Zoom ${zoomPercent} percent`}>
        {zoomPercent}%
      </span>
      <button
        type="button"
        className="stage-vp-btn"
        aria-label="Zoom in diagram"
        title="Zoom in diagram"
        onClick={onZoomIn}
      >
        <Plus size={15} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="stage-vp-btn stage-vp-recenter"
        aria-label="Recenter diagram"
        title="Recenter diagram (R)"
        disabled={!freeView}
        onClick={onRecenter}
      >
        <Maximize2 size={14} aria-hidden="true" />
        <span>Recenter</span>
      </button>
      {needsExploreToggle ? (
        <button
          type="button"
          className={`stage-vp-btn stage-vp-explore ${exploreMode ? "is-active" : ""}`}
          aria-pressed={exploreMode}
          onClick={onToggleExplore}
        >
          <Hand size={14} aria-hidden="true" />
          <span>{exploreMode ? "Done exploring" : "Explore diagram"}</span>
        </button>
      ) : null}
    </div>
  );
}
