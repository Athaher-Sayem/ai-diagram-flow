"use client";

import { TransportBar } from "@/components/theater/TransportBar";
import { StageCanvas } from "@/components/theater/StageCanvas";
import { usePlayerStore } from "@/components/theater/PlayerProvider";
import { computePlayerView } from "@/lib/player/engine";
import type { PositionedScene } from "@/lib/scene/layout";

/** Sticky read-along stage with transport beneath it. */
export function PinnedStage({
  positioned,
  onToggleTheater,
}: {
  positioned: PositionedScene;
  onToggleTheater: () => void;
}) {
  const state = usePlayerStore((store) => store.state);
  const timings = usePlayerStore((store) => store.timings);
  const view = computePlayerView(state, positioned.scene, timings);

  const caption = view.showTitle
    ? `Title shot · ${positioned.scene.title}`
    : view.finished
      ? "Scene complete · Replay or ask a follow-up"
      : view.currentStep
        ? `Step ${view.stepNumber} of ${view.totalSteps} · ${view.currentStep.title}`
        : "";

  return (
    <aside className="pinned-stage-column" aria-label="Lesson stage" data-testid="pinned-stage">
      <div className="pinned-stage-sticky">
        <div className="panel pinned-stage-frame">
          <div className="pinned-stage-chrome">
            <span className="eyebrow">Theater stage</span>
            <span className="template-chip">{positioned.scene.template}</span>
          </div>
          <div className="pinned-stage-canvas">
            <StageCanvas
              positioned={positioned}
              caption={caption}
              mode="read-along"
              visualOverlay={false}
            />
          </div>
        </div>
        <TransportBar positioned={positioned} onToggleTheater={onToggleTheater} />
      </div>
    </aside>
  );
}
