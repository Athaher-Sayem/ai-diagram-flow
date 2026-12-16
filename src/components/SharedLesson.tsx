"use client";

import Link from "next/link";
import { useMemo } from "react";
import type { AnswerViewState } from "@/components/answer/WrittenAnswerPanel";
import { StageMark } from "@/components/StageMark";
import { PlayerClock } from "@/components/theater/PlayerClock";
import { PlayerProvider } from "@/components/theater/PlayerProvider";
import { PlayerSession } from "@/components/theater/PlayerSession";
import type { ClientLesson } from "@/lib/lessons/types";
import { buildTimeline } from "@/lib/player/timeline";

const noop = () => undefined;

const SHARED_ANSWER: AnswerViewState = {
  initialStreaming: false,
  initialError: null,
  followUpPending: false,
  followUpError: null,
  followUpProgress: null,
  lastFollowUpQuestion: null,
  streamingTurnIndex: null,
  onFollowUp: noop,
  onRetryInitialAnswer: noop,
  onRetryFollowUp: noop,
};

/** Public read-only view of a shared lesson: full player, no follow-ups. */
export function SharedLesson({ lesson }: { lesson: ClientLesson }) {
  const timings = useMemo(() => buildTimeline(lesson.positioned.scene), [lesson.positioned]);

  return (
    <div className="phase-one-app shared-app">
      <header className="site-header">
        <div className="site-shell header-row">
          <Link className="brand" href="/" title="Back to start">
            <span className="brand-mark">
              <StageMark />
            </span>
            <span>
              <span className="brand-name">Theater Mode</span>
              <span className="brand-sub">Visual learning</span>
            </span>
          </Link>
          <span className="template-chip">Shared lesson · read only</span>
          <Link className="btn btn-primary" href="/">
            Create your own lesson
          </Link>
        </div>
      </header>

      <main className="site-shell app-main">
        <PlayerProvider lessonKey={lesson.id} timings={timings}>
          <PlayerClock />
          <PlayerSession lesson={lesson} onNewTopic={noop} answer={SHARED_ANSWER} readOnly />
        </PlayerProvider>
      </main>
    </div>
  );
}
