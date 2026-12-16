"use client";

import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react";

type PreviewTransportProps = {
  state: "playing" | "finished" | "error";
  onPrev: () => void;
  onPlayPause: () => void;
  onNext: () => void;
  onRestart: () => void;
};

const COPY = {
  playing: {
    current: 7,
    total: 12,
    title: "Cache miss",
    narration: "Redis has no value for this key, so it returns nil.",
    fill: "58%",
  },
  finished: {
    current: 12,
    total: 12,
    title: "Redis is down",
    narration:
      "The GET fails, so the request falls back to the database and the browser still gets its data.",
    fill: "100%",
  },
  error: {
    current: 7,
    total: 12,
    title: "Cache miss",
    narration: "Redis has no value for this key, so it returns nil.",
    fill: "58%",
  },
} as const;

export function PreviewTransport({
  state,
  onPrev,
  onPlayPause,
  onNext,
  onRestart,
}: PreviewTransportProps) {
  const copy = COPY[state];
  const finished = state === "finished";

  return (
    <section className="panel transport-panel" aria-label="Playback controls">
      <div className="step-kicker">
        <strong>
          Step {copy.current} of {copy.total}
        </strong>
        <span aria-hidden="true">·</span>
        <span>Redis caching</span>
      </div>
      <h2 className="step-title">{copy.title}</h2>
      <p className="step-narration">{copy.narration}</p>

      <div className="control-row">
        <div className="control-cluster">
          <button
            type="button"
            className="icon-btn icon-btn-bordered"
            aria-label="Previous step"
            onClick={onPrev}
          >
            <ChevronLeft size={19} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-primary"
            aria-label={finished ? "Replay lesson" : "Play or pause"}
            onClick={onPlayPause}
          >
            {finished ? (
              <RotateCcw size={18} aria-hidden="true" />
            ) : state === "error" ? (
              <Play size={18} aria-hidden="true" fill="currentColor" />
            ) : (
              <Pause size={18} aria-hidden="true" fill="currentColor" />
            )}
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-bordered"
            aria-label="Next step"
            onClick={onNext}
          >
            <ChevronRight size={19} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Restart from the title shot"
            onClick={onRestart}
          >
            <RotateCcw size={17} aria-hidden="true" />
          </button>
        </div>

        <div className="timeline">
          <input
            className="ts-range"
            type="range"
            min={1}
            max={copy.total}
            value={copy.current}
            readOnly
            aria-label={`Timeline: step ${copy.current} of ${copy.total}`}
          />
          <div className="timeline-track" aria-hidden="true">
            <div className="timeline-fill" style={{ width: copy.fill }} />
          </div>
          <span className="timeline-count">
            {String(copy.current).padStart(2, "0")}/{copy.total}
          </span>
        </div>

        <div className="control-tail">
          <button type="button" className="speed-btn" aria-label="Playback speed: 1x">
            1x
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Enter theater fullscreen"
          >
            <Maximize2 size={17} aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
}
