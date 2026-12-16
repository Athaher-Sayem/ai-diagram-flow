"use client";

import { BookOpen, Plus } from "lucide-react";
import { useMemo } from "react";
import { computePlayerView } from "@/lib/player/engine";
import type { ClientLesson } from "@/lib/lessons/types";
import { InspectorPanel } from "./InspectorPanel";
import { usePlayerStore } from "./PlayerProvider";
import { StageCanvas } from "./StageCanvas";
import { TransportBar } from "./TransportBar";

type PlayerSessionProps = {
  lesson: ClientLesson;
  onNewTopic: () => void;
  isTheater?: boolean;
  onToggleTheater?: () => void;
};

export function PlayerSession({
  lesson,
  onNewTopic,
  isTheater = false,
  onToggleTheater,
}: PlayerSessionProps) {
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

      <section id="written-answer" className="answer-section" aria-labelledby="answer-title">
        <div className="panel answer-panel">
          <div className="answer-head">
            <div className="answer-head-title">
              <span className="answer-icon" aria-hidden="true">
                <BookOpen size={17} />
              </span>
              <div>
                <p className="eyebrow">Written answer</p>
                <h2
                  id="answer-title"
                  style={{ marginTop: 3, fontSize: 18, letterSpacing: "-0.02em" }}
                >
                  {lesson.topic}
                </h2>
              </div>
            </div>
            <span className="template-chip">
              {scene.template} · {scene.steps.length}-step scene
            </span>
          </div>
          <div className="answer-body" style={{ display: "block" }}>
            <p className="answer-p" style={{ marginTop: 0 }}>
              The animated scene is playing above. The full written answer streams into this area
              once the answer pipeline is connected.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
