"use client";

import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react";
import { useRef, useState, type MouseEvent } from "react";
import { SPEEDS, clamp, computePlayerView, type PlayerSpeed } from "@/lib/player/engine";
import type { PositionedScene } from "@/lib/scene/layout";
import { usePlayerApi, usePlayerStore } from "./PlayerProvider";

type TransportBarProps = {
  positioned: PositionedScene;
  isTheater?: boolean;
  onToggleTheater?: () => void;
};

type HoverState = { index: number; percent: number };

export function TransportBar({ positioned, isTheater = false, onToggleTheater }: TransportBarProps) {
  const api = usePlayerApi();
  const state = usePlayerStore((store) => store.state);
  const timings = usePlayerStore((store) => store.timings);
  const view = computePlayerView(state, positioned.scene, timings);
  const total = view.totalSteps;
  const step = view.currentStep;
  const finished = view.finished;
  const titleScreen = view.showTitle;
  const [hover, setHover] = useState<HoverState | null>(null);
  const trackRef = useRef<HTMLDivElement>(null);

  const cursor = view.cursor;
  const timelineValue = cursor < 0 ? 1 : Math.min(total, cursor + 1);
  const fillPercent = cursor < 0 ? 0 : ((cursor + 1) / Math.max(1, total)) * 100;
  const playing = state.status === "playing" && !finished;

  const kicker = titleScreen
    ? `Intro · ${total} steps`
    : `Step ${view.stepNumber} of ${total}`;
  const title = titleScreen ? positioned.scene.title : (step?.title ?? positioned.scene.title);
  const narration = titleScreen
    ? "The stage is about to begin — the first step starts in a moment."
    : (step?.narration ?? "");

  function changeSpeed() {
    const index = SPEEDS.indexOf(state.speed as PlayerSpeed);
    const next = SPEEDS[(index + 1) % SPEEDS.length];
    api.getState().setSpeed(next);
  }

  function handleTrackMouseMove(event: MouseEvent<HTMLDivElement>) {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || total === 0) return;
    const ratio = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    const index = clamp(Math.floor(ratio * total), 0, total - 1);
    const percent = clamp(ratio * 100, 8, 92);
    setHover((previous) =>
      previous && previous.index === index && Math.abs(previous.percent - percent) < 0.4
        ? previous
        : { index, percent },
    );
  }

  return (
    <section className="panel transport-panel" aria-label="Playback controls">
      <div className="step-kicker">
        <strong>{kicker}</strong>
        <span aria-hidden="true">·</span>
        <span>{positioned.scene.template}</span>
      </div>
      <h2 className="step-title">{title}</h2>
      <p className="step-narration">{narration}</p>

      <div className="control-row">
        <div className="control-cluster">
          <button
            type="button"
            className="icon-btn icon-btn-bordered"
            aria-label="Previous step"
            aria-keyshortcuts="ArrowLeft"
            title="Previous step (Left arrow)"
            onClick={() => api.getState().prev()}
            disabled={cursor < 0 && !finished}
          >
            <ChevronLeft size={19} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-primary"
            aria-label={finished ? "Replay lesson" : playing ? "Pause" : "Play"}
            aria-keyshortcuts="Space"
            title={finished ? "Replay lesson (Space)" : playing ? "Pause (Space)" : "Play (Space)"}
            onClick={() => api.getState().togglePlay()}
          >
            {finished ? (
              <RotateCcw size={18} aria-hidden="true" />
            ) : playing ? (
              <Pause size={18} aria-hidden="true" fill="currentColor" />
            ) : (
              <Play size={18} aria-hidden="true" fill="currentColor" />
            )}
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-bordered"
            aria-label="Next step"
            aria-keyshortcuts="ArrowRight"
            title="Next step (Right arrow)"
            onClick={() => api.getState().next()}
            disabled={finished}
          >
            <ChevronRight size={19} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Restart from the title shot"
            title="Restart from the title shot"
            onClick={() => api.getState().restart()}
          >
            <RotateCcw size={17} aria-hidden="true" />
          </button>
        </div>

        <div className="timeline">
          <div
            ref={trackRef}
            className="timeline-track-wrap"
            onMouseMove={handleTrackMouseMove}
            onMouseLeave={() => setHover(null)}
          >
            <div className="timeline-track" aria-hidden="true">
              <div className="timeline-fill" style={{ width: `${fillPercent}%` }} />
            </div>
            <input
              className="ts-range"
              type="range"
              min={1}
              max={total}
              step={1}
              value={timelineValue}
              onChange={(event) => api.getState().scrubTo(Number(event.target.value) - 1)}
              aria-label="Timeline — jump to a step and show its finished state"
              aria-valuetext={
                titleScreen
                  ? "Title shot"
                  : `Step ${view.stepNumber} of ${total}: ${step?.title ?? ""}`
              }
            />
            {hover ? (
              <div
                className="timeline-tooltip"
                role="tooltip"
                style={{ left: `${hover.percent}%` }}
              >
                {hover.index + 1}. {positioned.scene.steps[hover.index]?.title}
              </div>
            ) : null}
          </div>
          <span className="timeline-count" aria-hidden="true">
            {titleScreen ? "00" : String(view.stepNumber).padStart(2, "0")}/{total}
          </span>
        </div>

        <div className="control-tail">
          <button
            type="button"
            className="speed-btn"
            aria-label={`Playback speed ${state.speed}x. Click to change.`}
            title="Change playback speed"
            onClick={changeSpeed}
          >
            {state.speed}x
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label={isTheater ? "Exit theater fullscreen" : "Enter theater fullscreen"}
            aria-keyshortcuts="F"
            title={isTheater ? "Exit theater mode (Esc or F)" : "Theater mode (F)"}
            onClick={onToggleTheater}
            disabled={!onToggleTheater}
          >
            {isTheater ? (
              <Minimize2 size={17} aria-hidden="true" />
            ) : (
              <Maximize2 size={17} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </section>
  );
}
