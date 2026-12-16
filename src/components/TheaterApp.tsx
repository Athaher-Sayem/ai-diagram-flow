"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { AnswerViewState } from "@/components/answer/WrittenAnswerPanel";
import { EmptyState } from "@/components/EmptyState";
import { GeneratingView } from "@/components/GeneratingView";
import { GenerationErrorView } from "@/components/GenerationErrorView";
import { HistoryPanel, type HistoryEntry } from "@/components/HistoryPanel";
import { PromptForm } from "@/components/PromptForm";
import { SiteHeader } from "@/components/SiteHeader";
import { FailedDiagramSession } from "@/components/theater/FailedDiagramSession";
import { PlayerClock } from "@/components/theater/PlayerClock";
import { PlayerProvider } from "@/components/theater/PlayerProvider";
import { PlayerSession } from "@/components/theater/PlayerSession";
import {
  consumeLessonStream,
  LessonHttpError,
  postFollowUpStream,
  postLessonStream,
} from "@/lib/client/lesson-stream";
import {
  applyGenerationProgress,
  createGenerationStages,
  type GenerationStage,
} from "@/lib/client/generation-stages";
import {
  appendTurnDelta,
  completeTurn,
  removeIncompleteTurn,
  startPendingTurn,
} from "@/lib/client/turn-stream";
import { formatRelativeTime } from "@/lib/client/time";
import type { ExampleId } from "@/lib/exampleTopics";
import type { ClientLesson, ExampleLesson, LessonTurn } from "@/lib/lessons/types";
import { buildTimeline } from "@/lib/player/timeline";

type AppMode = "empty" | "history" | "generating" | "playing" | "diagram-error" | "error";

type GenerationErrorState = {
  topic: string;
  message: string;
  code?: string;
  retryable?: boolean;
};

type FallbackLesson = {
  id: string;
  topic: string;
  turns: LessonTurn[];
  saved?: boolean;
  isExample?: boolean;
};

type HistoryApiEntry = {
  id: string;
  topic: string;
  title: string;
  template: string;
  stepCount: number;
  updatedAt: string;
  shareId: string | null;
};

function toHistoryEntry(entry: HistoryApiEntry): HistoryEntry {
  return {
    id: entry.id,
    topic: entry.topic,
    template: entry.template,
    stepCount: entry.stepCount,
    when: formatRelativeTime(entry.updatedAt),
    summary: entry.title,
  };
}

export function TheaterApp({ examples }: { examples: ExampleLesson[] }) {
  const [mode, setMode] = useState<AppMode>("empty");
  const [draft, setDraft] = useState("");
  const [activeLesson, setActiveLesson] = useState<ClientLesson | null>(null);
  const [fallbackLesson, setFallbackLesson] = useState<FallbackLesson | null>(null);
  const [generatingTopic, setGeneratingTopic] = useState("");
  const [stages, setStages] = useState<GenerationStage[]>(() => createGenerationStages());
  const [generationError, setGenerationError] = useState<GenerationErrorState | null>(null);
  const [historyReturn, setHistoryReturn] = useState<AppMode>("empty");
  const [historyEntries, setHistoryEntries] = useState<HistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyVersion, setHistoryVersion] = useState(0);
  const [sceneRevision, setSceneRevision] = useState(0);
  const [theaterMode, setTheaterMode] = useState(false);

  const [answerStreaming, setAnswerStreaming] = useState(false);
  const [answerError, setAnswerError] = useState<string | null>(null);
  const [streamingTurnIndex, setStreamingTurnIndex] = useState<number | null>(null);
  const [followUpPending, setFollowUpPending] = useState(false);
  const [followUpError, setFollowUpError] = useState<string | null>(null);
  const [followUpProgress, setFollowUpProgress] = useState<string | null>(null);
  const [lastFollowUpQuestion, setLastFollowUpQuestion] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const followUpAbortRef = useRef<AbortController | null>(null);
  const runIdRef = useRef(0);

  const positioned = activeLesson?.positioned ?? null;
  const timings = useMemo(
    () => (positioned ? buildTimeline(positioned.scene) : []),
    [positioned],
  );

  const showCompactPrompt = mode === "generating" || mode === "playing";

  // Stop any in-flight streams when the app unmounts.
  useEffect(() => {
    return () => {
      runIdRef.current += 1;
      abortRef.current?.abort();
      followUpAbortRef.current?.abort();
    };
  }, []);

  // Load the visitor's saved lessons on mount and after a lesson is saved.
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const response = await fetch("/api/history", { cache: "no-store" });
        const data = (await response.json().catch(() => null)) as
          | { entries?: HistoryApiEntry[]; error?: { message?: string } }
          | null;
        if (!active) return;
        if (!response.ok) {
          setHistoryError(data?.error?.message ?? "Could not load your history right now.");
          return;
        }
        setHistoryError(null);
        setHistoryEntries((data?.entries ?? []).map(toHistoryEntry));
      } catch {
        if (active) setHistoryError("Could not load your history right now.");
      } finally {
        if (active) setHistoryLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [historyVersion]);

  // Entering the theater, the generating view, history or an error view from
  // lower on the page should bring the header back into view. Follow-up scene
  // revisions keep the current scroll position so the answer stays in view.
  useEffect(() => {
    if (
      mode === "playing" ||
      mode === "generating" ||
      mode === "error" ||
      mode === "diagram-error" ||
      mode === "history"
    ) {
      window.scrollTo(0, 0);
    }
  }, [mode]);

  function resetAnswerState() {
    setAnswerStreaming(false);
    setAnswerError(null);
    setStreamingTurnIndex(null);
    setFollowUpPending(false);
    setFollowUpError(null);
    setFollowUpProgress(null);
    setLastFollowUpQuestion(null);
    setFallbackLesson(null);
  }

  function cancelActiveGeneration() {
    runIdRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
  }

  function cancelActiveFollowUp() {
    followUpAbortRef.current?.abort();
    followUpAbortRef.current = null;
  }

  function newLesson() {
    cancelActiveGeneration();
    cancelActiveFollowUp();
    resetAnswerState();
    setTheaterMode(false);
    setMode("empty");
    setActiveLesson(null);
    setDraft("");
    setGeneratingTopic("");
    setGenerationError(null);
    setStages(createGenerationStages());
    setSceneRevision(0);
  }

  function selectExample(exampleId: ExampleId) {
    const example = examples.find((item) => item.exampleId === exampleId);
    if (!example) return;
    cancelActiveGeneration();
    cancelActiveFollowUp();
    resetAnswerState();
    setTheaterMode(false);
    setGenerationError(null);
    setActiveLesson(example.lesson);
    setDraft(example.lesson.topic);
    setSceneRevision((value) => value + 1);
    setMode("playing");
  }

  function startGeneration(topicOverride?: string) {
    const value = (typeof topicOverride === "string" ? topicOverride : draft).trim();
    if (!value) return;

    cancelActiveGeneration();
    cancelActiveFollowUp();
    resetAnswerState();
    setTheaterMode(false);

    const controller = new AbortController();
    abortRef.current = controller;
    const runId = runIdRef.current + 1;
    runIdRef.current = runId;

    setDraft(value);
    setGeneratingTopic(value);
    setStages(createGenerationStages());
    setGenerationError(null);
    setMode("generating");

    let target: "lesson" | "fallback" | null = null;
    let sceneReceived = false;
    let failureReceived = false;
    let answerCompleted = false;
    let answerFailed = false;
    let lessonIdFromMeta: string | null = null;
    let cachedFromMeta = false;

    void (async () => {
      try {
        const response = await postLessonStream(value, controller.signal);
        await consumeLessonStream(response, (event) => {
          if (runIdRef.current !== runId) return;

          switch (event.event) {
            case "meta":
              lessonIdFromMeta = event.data.lessonId;
              cachedFromMeta = Boolean(event.data.cached);
              break;

            case "progress":
              setStages((previous) => applyGenerationProgress(previous, event.data));
              break;

            case "scene-ready": {
              sceneReceived = true;
              target = "lesson";
              const lesson: ClientLesson = {
                id: event.data.lessonId,
                topic: value,
                material: null,
                positioned: event.data.positioned,
                turns: [],
                isExample: false,
                saved: false,
                cached: cachedFromMeta,
              };
              setGenerationError(null);
              setFallbackLesson(null);
              setAnswerError(null);
              setAnswerStreaming(true);
              setStreamingTurnIndex(0);
              setActiveLesson(lesson);
              setSceneRevision((revision) => revision + 1);
              setMode("playing");
              break;
            }

            case "diagram-error":
              if (sceneReceived) break;
              failureReceived = true;
              target = "fallback";
              setAnswerStreaming(true);
              setAnswerError(null);
              setStreamingTurnIndex(0);
              setFallbackLesson({
                id: lessonIdFromMeta ?? "pending-lesson",
                topic: value,
                turns: [],
                saved: false,
              });
              setMode("diagram-error");
              break;

            case "answer-plan": {
              const turnId = `turn-${Date.now()}`;
              setStreamingTurnIndex(event.data.turnIndex);
              if (target === "fallback") {
                setFallbackLesson((previous) =>
                  previous
                    ? {
                        ...previous,
                        turns: startPendingTurn(
                          previous.turns,
                          event.data.turnIndex,
                          event.data.sections,
                          null,
                          turnId,
                        ),
                      }
                    : previous,
                );
              } else if (target === "lesson") {
                setActiveLesson((previous) =>
                  previous
                    ? {
                        ...previous,
                        turns: startPendingTurn(
                          previous.turns,
                          event.data.turnIndex,
                          event.data.sections,
                          null,
                          turnId,
                        ),
                      }
                    : previous,
                );
              }
              break;
            }

            case "answer-delta":
              if (target === "fallback") {
                setFallbackLesson((previous) =>
                  previous
                    ? {
                        ...previous,
                        turns: appendTurnDelta(
                          previous.turns,
                          event.data.turnIndex,
                          event.data.sectionId,
                          event.data.delta,
                        ),
                      }
                    : previous,
                );
              } else if (target === "lesson") {
                setActiveLesson((previous) =>
                  previous
                    ? {
                        ...previous,
                        turns: appendTurnDelta(
                          previous.turns,
                          event.data.turnIndex,
                          event.data.sectionId,
                          event.data.delta,
                        ),
                      }
                    : previous,
                );
              }
              break;

            case "answer-done":
              answerCompleted = true;
              setAnswerStreaming(false);
              setStreamingTurnIndex(null);
              setAnswerError(null);
              if (target === "fallback") {
                setFallbackLesson((previous) =>
                  previous
                    ? {
                        ...previous,
                        turns: completeTurn(
                          previous.turns,
                          event.data.turnIndex,
                          event.data.sections,
                          event.data.followUps,
                        ),
                      }
                    : previous,
                );
              } else if (target === "lesson") {
                setActiveLesson((previous) =>
                  previous
                    ? {
                        ...previous,
                        turns: completeTurn(
                          previous.turns,
                          event.data.turnIndex,
                          event.data.sections,
                          event.data.followUps,
                        ),
                      }
                    : previous,
                );
              }
              break;

            case "error":
              if (event.data.scope === "answer") {
                answerFailed = true;
                failureReceived = true;
                setAnswerStreaming(false);
                setStreamingTurnIndex(null);
                setAnswerError(event.data.message);
              } else if (!sceneReceived && target !== "fallback") {
                failureReceived = true;
                setGenerationError({
                  topic: value,
                  message: event.data.message,
                  code: event.data.code,
                  retryable: event.data.retryable ?? true,
                });
                setMode("error");
              }
              break;

            case "done": {
              const wasSaved = Boolean(event.data.saved) && !event.data.diagramFailed;
              if (target === "lesson") {
                setActiveLesson((previous) =>
                  previous ? { ...previous, saved: wasSaved } : previous,
                );
              }
              if (wasSaved) setHistoryVersion((version) => version + 1);
              break;
            }

            default:
              break;
          }
        });

        if (runIdRef.current !== runId || controller.signal.aborted) return;

        if (!sceneReceived && target !== "fallback" && !failureReceived) {
          setGenerationError({
            topic: value,
            message: "The scene stream ended before a diagram was ready. Please try again.",
            code: "empty_stream",
            retryable: true,
          });
          setMode("error");
          return;
        }

        if ((sceneReceived || target === "fallback") && !answerCompleted && !answerFailed) {
          setAnswerStreaming(false);
          setStreamingTurnIndex(null);
          setAnswerError("The answer stream ended before it finished. Please try again.");
        }
      } catch (error) {
        if (runIdRef.current !== runId || controller.signal.aborted) return;
        const message =
          error instanceof LessonHttpError
            ? error.message
            : "Could not reach the server. Check your connection and try again.";

        if (sceneReceived || target === "fallback" || target === "lesson") {
          if (!answerCompleted) {
            setAnswerStreaming(false);
            setStreamingTurnIndex(null);
            setAnswerError(message);
          }
          return;
        }

        setGenerationError({
          topic: value,
          message,
          code: error instanceof LessonHttpError ? "request_failed" : "network",
          retryable: true,
        });
        setMode("error");
      }
    })();
  }

  function cancelGeneration() {
    cancelActiveGeneration();
    resetAnswerState();
    setGenerationError(null);
    setTheaterMode(false);
    if (activeLesson) {
      setDraft(activeLesson.topic);
      setMode("playing");
    } else {
      setMode("empty");
    }
  }

  function editFailedTopic() {
    const topic = generationError?.topic ?? draft;
    cancelActiveGeneration();
    cancelActiveFollowUp();
    resetAnswerState();
    setGenerationError(null);
    setActiveLesson(null);
    setDraft(topic);
    setMode("empty");
  }

  function startFollowUp(question: string) {
    const lesson = activeLesson;
    const cleanQuestion = question.trim();
    if (!lesson || cleanQuestion.length < 3 || followUpPending || answerStreaming) return;

    cancelActiveFollowUp();
    const controller = new AbortController();
    followUpAbortRef.current = controller;
    const lessonIdAtStart = lesson.id;
    let targetLessonId = lesson.id;
    let turnIndex = lesson.turns.length;
    let completed = false;
    let failed = false;

    setFollowUpPending(true);
    setFollowUpError(null);
    setFollowUpProgress("Planning the update");
    setLastFollowUpQuestion(cleanQuestion);

    void (async () => {
      try {
        const response = await postFollowUpStream(lessonIdAtStart, cleanQuestion, controller.signal);
        await consumeLessonStream(response, (event) => {
          if (controller.signal.aborted) return;

          switch (event.event) {
            case "meta":
              // Examples become a derived saved lesson only after the follow-up succeeds.
              // Keeping the original id until `done` lets a failed attempt be retried.
              targetLessonId = event.data.lessonId;
              break;

            case "progress":
              setFollowUpProgress(event.data.message);
              break;

            case "scene-ready":
              setActiveLesson((previous) =>
                previous
                  ? {
                      ...previous,
                      positioned: event.data.positioned,
                      saved: false,
                    }
                  : previous,
              );
              setSceneRevision((revision) => revision + 1);
              break;

            case "answer-plan": {
              turnIndex = event.data.turnIndex;
              const turnId = `turn-${Date.now()}`;
              setStreamingTurnIndex(turnIndex);
              setFollowUpProgress(null);
              setActiveLesson((previous) =>
                previous
                  ? {
                      ...previous,
                      turns: startPendingTurn(
                        previous.turns,
                        turnIndex,
                        event.data.sections,
                        cleanQuestion,
                        turnId,
                      ),
                    }
                  : previous,
              );
              break;
            }

            case "answer-delta":
              setActiveLesson((previous) =>
                previous
                  ? {
                      ...previous,
                      turns: appendTurnDelta(
                        previous.turns,
                        event.data.turnIndex,
                        event.data.sectionId,
                        event.data.delta,
                      ),
                    }
                  : previous,
              );
              break;

            case "answer-done":
              completed = true;
              setStreamingTurnIndex(null);
              setFollowUpProgress(null);
              setActiveLesson((previous) =>
                previous
                  ? {
                      ...previous,
                      turns: completeTurn(
                        previous.turns,
                        event.data.turnIndex,
                        event.data.sections,
                        event.data.followUps,
                      ),
                    }
                  : previous,
              );
              break;

            case "error":
              failed = true;
              setStreamingTurnIndex(null);
              setFollowUpError(event.data.message);
              setActiveLesson((previous) =>
                previous
                  ? { ...previous, turns: removeIncompleteTurn(previous.turns, turnIndex) }
                  : previous,
              );
              break;

            case "done": {
              // On failure the stored/example lesson was not changed; keep its id so a retry works.
              if (failed || !completed) break;
              const wasSaved = Boolean(event.data.saved) && !event.data.diagramFailed;
              setActiveLesson((previous) =>
                previous
                  ? {
                      ...previous,
                      id: targetLessonId,
                      saved: wasSaved,
                      isExample:
                        targetLessonId === lessonIdAtStart ? previous.isExample : false,
                    }
                  : previous,
              );
              if (wasSaved) setHistoryVersion((version) => version + 1);
              break;
            }

            default:
              break;
          }
        });

        if (controller.signal.aborted) return;
        if (!completed && !failed) {
          setFollowUpError("The follow-up stream ended before the answer finished. Please try again.");
          setActiveLesson((previous) =>
            previous
              ? { ...previous, turns: removeIncompleteTurn(previous.turns, turnIndex) }
              : previous,
          );
        }
      } catch (error) {
        if (controller.signal.aborted || completed) return;
        setFollowUpError(
          error instanceof LessonHttpError
            ? error.message
            : "Could not reach the server. Check your connection and try again.",
        );
        setActiveLesson((previous) =>
          previous
            ? { ...previous, turns: removeIncompleteTurn(previous.turns, turnIndex) }
            : previous,
        );
      } finally {
        if (followUpAbortRef.current === controller) followUpAbortRef.current = null;
        if (!controller.signal.aborted) {
          setFollowUpPending(false);
          setFollowUpProgress(null);
          setStreamingTurnIndex(null);
        }
      }
    })();
  }

  function openHistory() {
    if (mode !== "history") setHistoryReturn(mode);
    setTheaterMode(false);
    setHistoryLoading(true);
    setHistoryVersion((version) => version + 1);
    setMode("history");
  }

  async function openHistoryEntry(id: string) {
    try {
      const response = await fetch(`/api/lessons/${encodeURIComponent(id)}`, {
        cache: "no-store",
      });
      const data = (await response.json().catch(() => null)) as
        | { lesson?: ClientLesson; error?: { message?: string } }
        | null;
      if (!response.ok || !data?.lesson) {
        throw new Error(data?.error?.message ?? "Could not open that lesson right now.");
      }
      cancelActiveGeneration();
      cancelActiveFollowUp();
      resetAnswerState();
      setTheaterMode(false);
      setGenerationError(null);
      setHistoryError(null);
      setActiveLesson({ ...data.lesson, isExample: false, saved: true });
      setDraft(data.lesson.topic);
      setSceneRevision((value) => value + 1);
      setMode("playing");
    } catch (error) {
      setHistoryError(
        error instanceof Error ? error.message : "Could not open that lesson right now.",
      );
    }
  }

  function closeHistory() {
    if (historyReturn === "playing" && activeLesson) {
      setMode("playing");
      return;
    }
    if (historyReturn === "diagram-error" && fallbackLesson) {
      setMode("diagram-error");
      return;
    }
    if (historyReturn === "generating" && generatingTopic) {
      setMode("generating");
      return;
    }
    if (historyReturn === "error" && generationError) {
      setMode("error");
      return;
    }
    setMode("empty");
  }

  const answerState: AnswerViewState = {
    initialStreaming: answerStreaming,
    initialError: answerError,
    followUpPending,
    followUpError,
    followUpProgress,
    lastFollowUpQuestion,
    streamingTurnIndex,
    onFollowUp: startFollowUp,
    onRetryInitialAnswer: () => {
      const topic = activeLesson?.topic ?? fallbackLesson?.topic ?? draft;
      startGeneration(topic);
    },
    onRetryFollowUp: () => {
      if (lastFollowUpQuestion) startFollowUp(lastFollowUpQuestion);
    },
  };

  return (
    <div className={`phase-one-app ${theaterMode && mode === "playing" ? "theater-on" : ""}`}>
      <SiteHeader
        onHome={newLesson}
        onHistory={openHistory}
        historyActive={mode === "history"}
        historyCount={historyEntries.length}
      >
        {showCompactPrompt ? (
          <PromptForm
            variant="compact"
            value={draft}
            onChange={setDraft}
            onSubmit={startGeneration}
            disabled={mode === "generating"}
            submitLabel={mode === "generating" ? "Working" : "Go"}
          />
        ) : null}
      </SiteHeader>

      <main id="main-content" className="site-shell app-main">
        {mode === "empty" ? (
          <EmptyState
            value={draft}
            onChange={setDraft}
            onSubmit={startGeneration}
            onSelectExample={selectExample}
          />
        ) : null}

        {mode === "history" ? (
          <HistoryPanel
            entries={historyEntries}
            loading={historyLoading}
            error={historyError}
            onSelect={openHistoryEntry}
            onClose={closeHistory}
            onNew={newLesson}
          />
        ) : null}

        {mode === "generating" ? (
          <GeneratingView
            topic={generatingTopic}
            stages={stages}
            onCancel={cancelGeneration}
          />
        ) : null}

        {mode === "error" && generationError ? (
          <GenerationErrorView
            topic={generationError.topic}
            message={generationError.message}
            code={generationError.code}
            retryable={generationError.retryable}
            onRetry={() => startGeneration(generationError.topic)}
            onEdit={editFailedTopic}
          />
        ) : null}

        {mode === "diagram-error" && fallbackLesson ? (
          <FailedDiagramSession
            lesson={fallbackLesson}
            answer={answerState}
            onNewTopic={newLesson}
            onRetryDiagram={() => startGeneration(fallbackLesson.topic)}
          />
        ) : null}

        {mode === "playing" && activeLesson ? (
          <PlayerProvider
            key={`${activeLesson.id}:${sceneRevision}`}
            lessonKey={activeLesson.id}
            timings={timings}
          >
            <PlayerClock />
            <PlayerSession
              lesson={activeLesson}
              onNewTopic={newLesson}
              answer={answerState}
              isTheater={theaterMode}
              onToggleTheater={() => setTheaterMode((value) => !value)}
            />
          </PlayerProvider>
        ) : null}
      </main>

      <footer className="site-shell site-footer">
        <span>
          Scenes are validated scripts rendered by our own stage — never AI-drawn SVG or HTML.
        </span>
        <span>
          Built with <code>Next.js</code> · <code>React Flow</code> · <code>Motion</code>
        </span>
      </footer>
    </div>
  );
}
