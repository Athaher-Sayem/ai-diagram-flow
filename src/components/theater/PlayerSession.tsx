"use client";

import { Plus } from "lucide-react";
import { useMemo } from "react";
import {
  WrittenAnswerPanel,
  type AnswerViewState,
} from "@/components/answer/WrittenAnswerPanel";
import { computePlayerView } from "@/lib/player/engine";
import type { ClientLesson } from "@/lib/lessons/types";
import { InspectorPanel } from "./InspectorPanel";
import { usePlayerApi, usePlayerStore } from "./PlayerProvider";
import { StageCanvas } from "./StageCanvas";
import { TransportBar } from "./TransportBar";

type PlayerSessionProps = {
  lesson: ClientLesson;
  onNewTopic: () => void;
  answer: AnswerViewState;
  isTheater?: boolean;
  onToggleTheater?: () => void;
};

export function PlayerSession({
  lesson,
  onNewTopic,
  answer,
  isTheater = false,
  onToggleTheater,
}: PlayerSessionProps) {
  const api = usePlayerApi();
  const positioned = lesson.positioned;
  const scene = positioned.scene;
  const state = usePlayerStore((store) => store.state);
  const timings = usePlayerStore((store) => store.timings);
  const view = useMemo(() => computePlayerView(state, scene, timings), [state, scene, timings]);

  const dotActive = state.status === "playing" && !view.finished;
  const chromeStatus = view.showTitle
    ? "Opening"
    : view.finished
      ? "Recap"
      : `Step ${view.stepNumber} of ${view.totalSteps}`;
  const meta = [
    scene.template,
    `${scene.steps.length} steps`,
    lesson.isExample ? "Hand-built example" : "AI lesson",
  ].join(" · ");
  const activeStepId =
    view.cursor >= 0 ? (scene.steps[view.cursor]?.id ?? null) : null;

  function jumpToStep(stepIndex: number) {
    api.getState().scrubTo(stepIndex);
  }

  return (
    <div data-testid="player-session">
      <div className="workspace-top">
        <div className="workspace-bar">
          <div className="workspace-topic">
            <p className="workspace-topic-title" title={lesson.topic}>
              {lesson.topic}
            </p>
            <p className="workspace-topic-meta">{meta}</p>
          </div>
          <div className="workspace-actions">
            <button type="button" className="btn btn-outline" onClick={onNewTopic}>
              <Plus size={16} aria-hidden="true" />
              New topic
            </button>
          </div>
        </div>
      </div>

      <div className="theater-layout">
        <section className="panel stage-panel" aria-label="Theater stage">
          <div className="stage-chrome">
            <span className="stage-chrome-left">
              <span className={`stage-dot ${dotActive ? "" : "is-paused"}`} aria-hidden="true" />
              <span className="stage-label">
                Theater stage · <strong>{chromeStatus}</strong>
              </span>
            </span>
            <span className="template-chip">{scene.template}</span>
          </div>

          <div className="stage-surface">
            <span className="stage-frame-corner tl" aria-hidden="true" />
            <span className="stage-frame-corner bl" aria-hidden="true" />
            <div className="stage-content">
              <StageCanvas positioned={positioned} />
            </div>
          </div>
        </section>

        <InspectorPanel
          step={view.currentStep}
          stepNumber={view.stepNumber}
          settled={view.settled}
        />

        <TransportBar
          positioned={positioned}
          isTheater={isTheater}
          onToggleTheater={onToggleTheater}
        />
      </div>

      <WrittenAnswerPanel
        lesson={{
          id: lesson.id,
          topic: lesson.topic,
          turns: lesson.turns,
          isExample: lesson.isExample ?? false,
          saved: lesson.saved ?? false,
        }}
        scene={scene}
        activeStepId={activeStepId}
        answer={answer}
        onJumpToStep={jumpToStep}
      />
    </div>
  );
}
