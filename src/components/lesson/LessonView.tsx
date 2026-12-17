"use client";

import { LoaderCircle, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MarkdownBody } from "@/components/answer/MarkdownBody";
import { PlayerClock } from "@/components/theater/PlayerClock";
import { PlayerProvider, usePlayerApi, usePlayerStore } from "@/components/theater/PlayerProvider";
import type { PositionedScene } from "@/lib/scene/layout";
import { getStepPackets, stepHasFailure } from "@/lib/scene/schema";
import { buildTimeline } from "@/lib/player/timeline";
import { computePlayerView } from "@/lib/player/engine";
import { buildLessonView } from "@/lib/lessons/view";
import { ChapterArticle } from "./ChapterArticle";
import { ChapterRail } from "./ChapterRail";
import { FollowUpComposer } from "./FollowUpComposer";
import { LessonMasthead } from "./LessonMasthead";
import { PinnedStage } from "./PinnedStage";
import { StagePlaceholder } from "./StagePlaceholder";
import { TheaterOverlay } from "./TheaterOverlay";
import { useLessonShortcuts } from "./useLessonShortcuts";
import { useReadAlongSync, type ReadAlongActiveInfo } from "./useReadAlongSync";
import type { UseLessonSessionResult } from "./useLessonSession";

export type LessonMode = "saved" | "example" | "shared" | "creating";

export type LessonViewProps = {
  sessionKey: string;
  session: UseLessonSessionResult;
  mode: LessonMode;
  readOnly?: boolean;
  onCancelGeneration?: () => void;
};

function StepTranscript({ positioned }: { positioned: PositionedScene }) {
  const scene = positioned.scene;
  const nodeLabel = (id: string) => scene.nodes.find((node) => node.id === id)?.label ?? id;
  return (
    <div className="sr-only" data-testid="step-transcript">
      <h2>Step transcript for {scene.title}</h2>
      <p>
        {scene.title}. {scene.steps.length} steps across {scene.nodes.length} blocks.
      </p>
      <ol>
        {scene.steps.map((step, index) => {
          const packets = getStepPackets(step);
          return (
            <li key={step.id}>
              <h3>
                Step {index + 1}: {step.title}
              </h3>
              <p>{step.narration}</p>
              <p>Why: {step.why}</p>
              {step.activeNodes.length > 0 ? (
                <p>Active blocks: {step.activeNodes.map(nodeLabel).join(", ")}.</p>
              ) : null}
              {packets.length > 0 ? (
                <p>
                  Packets: {packets.map((packet) => `${packet.label} (${packet.type})`).join(", ")}.
                </p>
              ) : null}
              {step.visual ? (
                <p>
                  Visual detail: {step.visual.title}.{step.visual.note ? ` ${step.visual.note}` : ""}
                </p>
              ) : null}
              {step.code ? <p>Code file: {step.code.file}.</p> : null}
              {stepHasFailure(step) ? <p>This step includes a failure state.</p> : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function A11yAnnouncer({ positioned }: { positioned: PositionedScene }) {
  const state = usePlayerStore((store) => store.state);
  const timings = usePlayerStore((store) => store.timings);
  const view = computePlayerView(state, positioned.scene, timings);
  const announcement = view.showTitle
    ? `Title shot. ${positioned.scene.title}. ${positioned.scene.steps.length} steps, ${positioned.scene.nodes.length} blocks.`
    : view.finished
      ? `Scene complete. ${positioned.scene.title}.`
      : view.currentStep
        ? `Step ${view.stepNumber} of ${view.totalSteps}: ${view.currentStep.title}. ${view.currentStep.narration} Why: ${view.currentStep.why}`
        : "";

  return (
    <>
      <div
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="sr-step-announcement"
      >
        {announcement}
      </div>
      <StepTranscript positioned={positioned} />
    </>
  );
}

function StaticCreatingLayout({
  session,
  mode,
  onCancelGeneration,
}: {
  session: UseLessonSessionResult;
  mode: LessonMode;
  onCancelGeneration?: () => void;
}) {
  const { lesson, generation, answer } = session;
  if (!lesson) return null;
  const plan = lesson.plan ?? null;
  const viewModel = buildLessonView({ positioned: null, plan, turns: lesson.turns });
  const initialChapters = viewModel.chapters.filter((chapter) => !chapter.addedByTurn);
  const plannedSteps = plan
    ? plan.chapters.reduce((total, chapter) => total + chapter.steps.length, 0)
    : 0;
  const retryGeneration = () => {
    const topic = generation.topic || lesson.topic;
    session.actions.startGeneration(topic, generation.template);
  };

  const variant =
    generation.status === "diagram-failed"
      ? "diagram-failed"
      : generation.status === "error"
        ? "error"
        : "loading";
  const message =
    generation.status === "diagram-failed"
      ? generation.diagramError
      : generation.status === "error"
        ? generation.error?.message
        : null;

  return (
    <div className="lesson-page is-creating">
      <LessonMasthead
        lesson={lesson}
        mode={mode}
        chapterCount={initialChapters.length}
        stepCount={plannedSteps}
        estimatedMinutes={plan?.estimatedMinutes ?? null}
        canPlayTheater={false}
        onPlayTheater={() => undefined}
        canShare={false}
        shareState={session.shareState}
      />

      <div className="lesson-layout is-static">
        <div className="lesson-reader is-static-reader">
          {answer.initialError ? (
            <div className="answer-banner is-error" role="alert">
              <span>{answer.initialError}</span>
              <button type="button" className="btn btn-ghost" onClick={answer.onRetryInitialAnswer}>
                Generate again
              </button>
            </div>
          ) : null}
          {initialChapters.length > 0 ? (
            initialChapters.map((chapter) => (
              <ChapterArticle
                key={chapter.id}
                chapter={chapter}
                scene={null}
                streamingTurnIndex={answer.streamingTurnIndex}
                pendingInitial={!lesson.saved && !answer.initialError}
              />
            ))
          ) : (
            <div className="reader-skeleton" aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
              <span />
            </div>
          )}
        </div>
        <div className="lesson-stage-placeholder">
          <StagePlaceholder
            variant={variant}
            plan={plan}
            stages={generation.stages}
            message={message}
            onRetry={variant === "loading" ? undefined : retryGeneration}
            retryLabel={variant === "diagram-failed" ? "Retry diagram" : "Try again"}
            onCancel={
              variant === "loading" && onCancelGeneration ? onCancelGeneration : undefined
            }
          />
        </div>
      </div>
    </div>
  );
}

function LessonWithPlayer({
  session,
  mode,
  readOnly,
  positioned,
  viewModel,
}: {
  session: UseLessonSessionResult;
  mode: LessonMode;
  readOnly: boolean;
  positioned: PositionedScene;
  viewModel: ReturnType<typeof buildLessonView>;
}) {
  const { lesson, answer, shareState } = session;
  const api = usePlayerApi();
  const scene = positioned.scene;
  const [theaterOpen, setTheaterOpen] = useState(false);
  const readerRef = useRef<HTMLDivElement>(null);
  const restoreTheaterFocusRef = useRef(false);
  const initialChapterId = viewModel.chapters[0]?.id ?? null;

  // Theater mode replaces the page subtree, so the trigger button is remounted
  // when theater closes. Restore focus to it after that remount.
  useEffect(() => {
    if (theaterOpen || !restoreTheaterFocusRef.current) return;
    restoreTheaterFocusRef.current = false;
    const frame = requestAnimationFrame(() => {
      document.querySelector<HTMLElement>("[data-theater-trigger]")?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [theaterOpen]);

  const handleActive = useCallback(
    ({ stepIndex }: ReadAlongActiveInfo) => {
      if (stepIndex === null) return;
      if (stepIndex < 0 || stepIndex >= scene.steps.length) return;
      const current = api.getState();
      if (current.state.status === "playing") return;
      const timing = current.timings[stepIndex];
      const already =
        current.state.cursor === stepIndex &&
        current.state.status === "paused" &&
        Boolean(timing) &&
        current.state.elapsedMs >= (timing?.totalMs ?? 0);
      if (!already) current.scrubTo(stepIndex);
    },
    [api, scene.steps.length],
  );

  const { activeChapterId } = useReadAlongSync({
    enabled: !theaterOpen,
    readerRef,
    initialChapterId,
    onActive: handleActive,
  });

  const jumpToChapter = useCallback(
    (chapterId: string) => {
      const chapter = viewModel.chapterForId(chapterId);
      const element = document.getElementById(`chapter-${chapterId}`);
      const reduce =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      element?.scrollIntoView({
        behavior: reduce ? "auto" : "smooth",
        block: "start",
      });
      if (chapter?.anchorStepIndex !== null && chapter?.anchorStepIndex !== undefined) {
        const current = api.getState();
        if (current.state.status !== "playing") current.scrubTo(chapter.anchorStepIndex);
      }
    },
    [api, viewModel],
  );

  const jumpToStep = useCallback(
    (stepIndex: number) => {
      api.getState().scrubTo(stepIndex);
    },
    [api],
  );

  const currentChapterId = activeChapterId ?? initialChapterId;
  const chapterList = viewModel.chapters;
  const currentChapterIndex = Math.max(
    0,
    chapterList.findIndex((chapter) => chapter.id === currentChapterId),
  );
  const stepToChapterDelta = useCallback(
    (delta: number) => {
      if (chapterList.length === 0) return;
      const targetIndex = Math.max(
        0,
        Math.min(chapterList.length - 1, currentChapterIndex + delta),
      );
      const target = chapterList[targetIndex];
      if (target) {
        const element = document.getElementById(`chapter-${target.id}`);
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        element?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
        if (target.anchorStepIndex !== null && api.getState().state.status !== "playing") {
          api.getState().scrubTo(target.anchorStepIndex);
        }
      }
    },
    [api, chapterList, currentChapterIndex],
  );

  useLessonShortcuts({
    theaterOpen,
    onToggleTheater: () => {
      restoreTheaterFocusRef.current = true;
      setTheaterOpen((value) => !value);
    },
    onExitTheater: () => {
      restoreTheaterFocusRef.current = true;
      setTheaterOpen(false);
    },
    onPrevChapter: () => stepToChapterDelta(-1),
    onNextChapter: () => stepToChapterDelta(1),
  });

  if (!lesson) return null;

  const effectiveMode: LessonMode =
    mode === "example" && !lesson.isExample ? "saved" : mode;
  const plan = lesson.plan ?? null;
  const chapterCount = viewModel.chapters.length;
  const initialChapters = viewModel.chapters.filter((chapter) => !chapter.addedByTurn);
  const allowFollowUps =
    !readOnly && Boolean(lesson.isExample || lesson.saved) && mode !== "shared";
  const canShare =
    !readOnly && Boolean(lesson.saved) && !lesson.isExample && lesson.id !== "pending";
  const latestSuggestions =
    [...lesson.turns].reverse().find((turn) => turn.followUps.length > 0)?.followUps ?? [];

  function playInTheater() {
    restoreTheaterFocusRef.current = true;
    setTheaterOpen(true);
    if (api.getState().state.status !== "playing") api.getState().togglePlay();
  }

  if (theaterOpen) {
    return (
      <>
        <A11yAnnouncer positioned={positioned} />
        <TheaterOverlay
          positioned={positioned}
          onExit={() => {
            restoreTheaterFocusRef.current = true;
            setTheaterOpen(false);
          }}
        />
      </>
    );
  }

  return (
    <>
      <A11yAnnouncer positioned={positioned} />
      <div className="lesson-page">
        <LessonMasthead
          lesson={lesson}
          mode={effectiveMode}
          chapterCount={chapterCount}
          stepCount={scene.steps.length}
          estimatedMinutes={plan?.estimatedMinutes ?? null}
          canPlayTheater
          onPlayTheater={playInTheater}
          canShare={canShare}
          onShare={() => void session.actions.share()}
          shareState={shareState}
        />

        <div className="lesson-layout">
          <ChapterRail
            chapters={viewModel.chapters}
            activeChapterId={activeChapterId ?? initialChapterId}
            onSelectChapter={jumpToChapter}
          />

          <div className="lesson-reader" ref={readerRef}>
            {answer.initialError ? (
              <div className="answer-banner is-error" role="alert">
                <span>{answer.initialError}</span>
                <button type="button" className="btn btn-ghost" onClick={answer.onRetryInitialAnswer}>
                  Generate again
                </button>
              </div>
            ) : null}

            {initialChapters.map((chapter) => (
              <ChapterArticle
                key={chapter.id}
                chapter={chapter}
                scene={scene}
                streamingTurnIndex={answer.streamingTurnIndex}
                pendingInitial={mode === "creating" && !lesson.saved && !answer.initialError}
              />
            ))}

            <section className="followups-region" aria-label="Follow-ups">
              {viewModel.followUps.map((followUp) => (
                <article
                  key={followUp.turnId}
                  className="followup-turn"
                  data-testid="follow-up-turn"
                  aria-label={`Follow-up: ${followUp.question}`}
                >
                  <div className="followup-banner">
                    <p className="eyebrow">Follow-up</p>
                    <h2 className="followup-question">{followUp.question}</h2>
                  </div>
                  {followUp.sections.map(({ section, chapterId, stepIndex }) => {
                    const possibleChapter = chapterId
                      ? viewModel.chapterForId(chapterId)
                      : null;
                    if (
                      possibleChapter &&
                      possibleChapter.addedByTurn &&
                      possibleChapter.turnIndex === followUp.turnIndex
                    ) {
                      return (
                        <ChapterArticle
                          key={`${followUp.turnId}-${section.id}`}
                          chapter={possibleChapter}
                          scene={scene}
                          streamingTurnIndex={answer.streamingTurnIndex}
                          embeddedInFollowUp
                        />
                      );
                    }
                    const isStreamingSection = answer.streamingTurnIndex === followUp.turnIndex;
                    return (
                      <div
                        key={`${followUp.turnId}-${section.id}`}
                        id={`followup-${followUp.turnIndex}-${section.id}`}
                        className="followup-section"
                        data-readalong-block
                        data-chapter-id={chapterId ?? undefined}
                        data-step-index={stepIndex ?? undefined}
                        data-step-ids={section.stepIds.join(" ")}
                      >
                        <div className="followup-section-head">
                          <h3 className="followup-section-title">{section.heading}</h3>
                          {stepIndex !== null ? (
                            <button
                              type="button"
                              className="section-jump"
                              onClick={() => jumpToStep(stepIndex)}
                            >
                              Show step {stepIndex + 1}
                            </button>
                          ) : null}
                        </div>
                        {section.body.trim() ? (
                          <MarkdownBody>{section.body}</MarkdownBody>
                        ) : isStreamingSection ? (
                          <div className="chapter-streaming" role="status" aria-live="polite">
                            <LoaderCircle size={16} className="spinner" aria-hidden="true" />
                            <span>Writing the follow-up answer…</span>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </article>
              ))}

              {answer.followUpError ? (
                <div className="answer-banner is-error" role="alert" data-testid="followup-error">
                  <span>{answer.followUpError}</span>
                  {answer.lastFollowUpQuestion ? (
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={answer.onRetryFollowUp}
                    >
                      <RotateCcw size={14} aria-hidden="true" />
                      Try again
                    </button>
                  ) : null}
                </div>
              ) : null}

              {answer.followUpPending ? (
                <div className="followup-status" role="status" aria-live="polite">
                  <LoaderCircle size={16} className="spinner" aria-hidden="true" />
                  <span>
                    {answer.followUpProgress ?? "Updating the diagram and writing the answer…"}
                  </span>
                </div>
              ) : null}

              {allowFollowUps ? (
                <FollowUpComposer
                  disabled={answer.initialStreaming}
                  pending={answer.followUpPending}
                  suggestions={latestSuggestions}
                  onAsk={answer.onFollowUp}
                />
              ) : !readOnly && mode !== "shared" ? (
                <p className="followup-hint followup-locked">
                  Follow-ups become available once this lesson is saved.
                </p>
              ) : null}
            </section>
          </div>

          <PinnedStage positioned={positioned} onToggleTheater={() => setTheaterOpen(true)} />
        </div>
      </div>
    </>
  );
}

/**
 * Unified lesson page used by /lessons/[id], /examples/[id], /s/[shareId] and
 * the /new creation flow. Renders in creating, saved, example, shared or
 * read-only modes from one session object.
 */
export function LessonView({
  sessionKey,
  session,
  mode,
  readOnly = false,
  onCancelGeneration,
}: LessonViewProps) {
  const { lesson } = session;
  const positioned = lesson?.positioned ?? null;
  const timings = useMemo(
    () => (positioned ? buildTimeline(positioned.scene) : []),
    [positioned],
  );
  const viewModel = useMemo(
    () =>
      buildLessonView({
        positioned,
        plan: lesson?.plan ?? null,
        turns: lesson?.turns ?? [],
      }),
    [positioned, lesson?.plan, lesson?.turns],
  );
  const initialStepIndex = useMemo(() => {
    const first = viewModel.chapters.find((chapter) => !chapter.addedByTurn);
    return first?.anchorStepIndex ?? 0;
  }, [viewModel.chapters]);

  if (!lesson) return null;

  if (!positioned) {
    return (
      <StaticCreatingLayout
        session={session}
        mode={mode}
        onCancelGeneration={onCancelGeneration}
      />
    );
  }

  return (
    <PlayerProvider
      key={sessionKey}
      lessonKey={lesson.id}
      timings={timings}
      initialStepIndex={initialStepIndex}
    >
      <PlayerClock />
      <LessonWithPlayer
        session={session}
        mode={mode}
        readOnly={readOnly}
        positioned={positioned}
        viewModel={viewModel}
      />
    </PlayerProvider>
  );
}
