"use client";

import { Play, Share2 } from "lucide-react";
import type { ShareState } from "@/lib/client/session-types";
import type { LessonSessionLesson } from "./useLessonSession";

export type LessonMastheadProps = {
  lesson: LessonSessionLesson;
  mode: "saved" | "example" | "shared" | "creating";
  chapterCount: number;
  stepCount: number;
  estimatedMinutes: number | null;
  canPlayTheater: boolean;
  onPlayTheater: () => void;
  canShare: boolean;
  onShare?: () => void;
  shareState: ShareState;
};

export function LessonMasthead({
  lesson,
  mode,
  chapterCount,
  stepCount,
  estimatedMinutes,
  canPlayTheater,
  onPlayTheater,
  canShare,
  onShare,
  shareState,
}: LessonMastheadProps) {
  const scene = lesson.positioned?.scene ?? null;
  const title = scene?.title ?? lesson.topic;
  const kicker =
    mode === "shared"
      ? "Shared lesson · read only"
      : mode === "example"
        ? `Hand-built example${scene ? ` · ${scene.template}` : ""}`
        : mode === "creating" && !lesson.saved
          ? "Building a lesson"
          : `Lesson${scene ? ` · ${scene.template}` : ""}`;

  const shareReady = shareState.status === "copied" ? shareState.url : null;
  const shareError = shareState.status === "error" ? shareState.message : null;

  return (
    <header className="lesson-masthead">
      <div className="masthead-copy">
        <p className="eyebrow masthead-kicker">{kicker}</p>
        <h1 className="masthead-title">{title}</h1>
        {lesson.topic && lesson.topic !== title ? (
          <p className="masthead-topic">{lesson.topic}</p>
        ) : null}
        <p className="masthead-meta">
          {chapterCount > 0 ? <span>{chapterCount} chapters</span> : null}
          {stepCount > 0 ? <span>{stepCount} steps</span> : null}
          {estimatedMinutes ? <span>~{estimatedMinutes} min</span> : null}
          {lesson.cached && mode !== "shared" ? <span>From cache</span> : null}
        </p>
      </div>

      <div className="masthead-actions">
        <button
          type="button"
          className="btn btn-primary"
          data-theater-trigger
          onClick={onPlayTheater}
          disabled={!canPlayTheater}
          title={canPlayTheater ? "Open fullscreen theater playback" : "The stage is not ready yet"}
        >
          <Play size={16} aria-hidden="true" />
          Play in theater
        </button>
        {canShare && onShare ? (
          <button
            type="button"
            className="btn btn-outline"
            onClick={onShare}
            disabled={shareState.status === "loading"}
            title="Create a public read-only link to this lesson"
          >
            <Share2 size={16} aria-hidden="true" />
            {shareState.status === "copied"
              ? "Link copied"
              : shareState.status === "loading"
                ? "Sharing…"
                : "Share"}
          </button>
        ) : null}
        {shareReady ? (
          <span className="share-status" role="status">
            Share link ready: <code>{shareReady}</code>
          </span>
        ) : null}
        {shareError ? (
          <span className="share-status is-error" role="alert">
            {shareError}
          </span>
        ) : null}
      </div>
    </header>
  );
}
