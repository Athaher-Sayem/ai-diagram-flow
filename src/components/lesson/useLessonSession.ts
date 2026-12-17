"use client";

import { useEffect, useRef, useState } from "react";
import {
  consumeLessonStream,
  LessonHttpError,
  postFollowUpStream,
  postLessonStream,
} from "@/lib/client/lesson-stream";
import {
  applyGenerationProgress,
  createGenerationStages,
} from "@/lib/client/generation-stages";
import type { AnswerViewState, GenerationErrorState, ShareState } from "@/lib/client/session-types";
import {
  appendTurnDelta,
  completeTurn,
  removeIncompleteTurn,
  startPendingTurn,
} from "@/lib/client/turn-stream";
import type { TemplateChoice } from "@/lib/lessons/input";
import type { LessonPlan } from "@/lib/lessons/plan";
import type { ClientLesson, LessonTurn } from "@/lib/lessons/types";
import type { PositionedScene } from "@/lib/scene/layout";
import { shareLesson } from "@/lib/client/api";

export type LessonSessionLesson = Omit<ClientLesson, "positioned" | "turns"> & {
  positioned: PositionedScene | null;
  turns: LessonTurn[];
};

export type LessonSessionPathMode = "creating" | "saved" | "example" | "shared";

export type GenerationStatus = "idle" | "connecting" | "planning" | "building" | "diagram-failed" | "error";

export type LessonGenerationState = {
  topic: string;
  template: TemplateChoice;
  stages: ReturnType<typeof createGenerationStages>;
  status: GenerationStatus;
  diagramError: string | null;
  error: GenerationErrorState | null;
};

export type UseLessonSessionOptions = {
  initialLesson: ClientLesson | null;
  pathMode: LessonSessionPathMode;
  autoStart?: { topic: string; template: TemplateChoice };
  readOnly?: boolean;
  onPathChange?: (path: string) => void;
};

export type UseLessonSessionResult = {
  lesson: LessonSessionLesson | null;
  answer: AnswerViewState;
  generation: LessonGenerationState;
  shareState: ShareState;
  sceneRevision: number;
  savedVersion: number;
  actions: {
    startGeneration: (topic: string, template: TemplateChoice) => void;
    cancelGeneration: () => void;
    startFollowUp: (question: string) => void;
    share: () => Promise<void>;
  };
};

function toSessionLesson(lesson: ClientLesson): LessonSessionLesson {
  return {
    ...lesson,
    positioned: lesson.positioned ?? null,
    turns: structuredClone(lesson.turns),
    plan: lesson.plan ?? null,
  };
}

function draftLesson(topic: string): LessonSessionLesson {
  return {
    id: "pending",
    topic,
    positioned: null,
    turns: [],
    plan: null,
    isExample: false,
    saved: false,
    cached: false,
  };
}

function initialGeneration(
  lesson: ClientLesson | null,
  autoStart: UseLessonSessionOptions["autoStart"],
): LessonGenerationState {
  const topic = autoStart?.topic ?? lesson?.topic ?? "";
  const template = autoStart?.template ?? "auto";
  return {
    topic,
    template,
    stages: createGenerationStages(),
    status: autoStart ? "connecting" : "idle",
    diagramError: null,
    error: null,
  };
}

/**
 * Owns one lesson's client state: plan-first streaming creation (for /new),
 * follow-ups with plan/scene updates and error recovery, and share links.
 */
export function useLessonSession({
  initialLesson,
  pathMode,
  autoStart,
  readOnly = false,
  onPathChange,
}: UseLessonSessionOptions): UseLessonSessionResult {
  const [lesson, setLesson] = useState<LessonSessionLesson | null>(() =>
    initialLesson
      ? toSessionLesson(initialLesson)
      : autoStart
        ? draftLesson(autoStart.topic)
        : null,
  );
  const [generation, setGeneration] = useState<LessonGenerationState>(() =>
    initialGeneration(initialLesson, autoStart),
  );
  const [shareState, setShareState] = useState<ShareState>({ status: "idle" });
  const [answerStreaming, setAnswerStreaming] = useState(false);
  const [answerError, setAnswerError] = useState<string | null>(null);
  const [streamingTurnIndex, setStreamingTurnIndex] = useState<number | null>(null);
  const [followUpPending, setFollowUpPending] = useState(false);
  const [followUpError, setFollowUpError] = useState<string | null>(null);
  const [followUpProgress, setFollowUpProgress] = useState<string | null>(null);
  const [lastFollowUpQuestion, setLastFollowUpQuestion] = useState<string | null>(null);
  const [sceneRevision, setSceneRevision] = useState(0);
  const [savedVersion, setSavedVersion] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const followUpAbortRef = useRef<AbortController | null>(null);
  const runIdRef = useRef(0);
  const onPathChangeRef = useRef(onPathChange);
  onPathChangeRef.current = onPathChange;

  function cancelGenerationInternal() {
    runIdRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
  }

  function cancelFollowUpInternal() {
    followUpAbortRef.current?.abort();
    followUpAbortRef.current = null;
  }

  function resetFollowUpState() {
    setFollowUpPending(false);
    setFollowUpError(null);
    setFollowUpProgress(null);
    setLastFollowUpQuestion(null);
  }

  async function startGeneration(topicRaw: string, template: TemplateChoice) {
    const topic = topicRaw.trim();
    if (!topic || readOnly) return;

    cancelGenerationInternal();
    cancelFollowUpInternal();
    const runId = runIdRef.current;
    const controller = new AbortController();
    abortRef.current = controller;

    setAnswerStreaming(false);
    setAnswerError(null);
    setStreamingTurnIndex(null);
    resetFollowUpState();
    setShareState({ status: "idle" });
    setSceneRevision(0);
    setLesson(draftLesson(topic));
    setGeneration({
      topic,
      template,
      stages: createGenerationStages(),
      status: "connecting",
      diagramError: null,
      error: null,
    });

    let sceneReceived = false;
    let planReceived = false;
    let diagramErrorReceived = false;
    let generationErrorEmitted = false;
    let answerCompleted = false;
    let answerFailed = false;
    let cachedFromMeta = false;

    try {
      const response = await postLessonStream(topic, controller.signal, template);
      await consumeLessonStream(response, (event) => {
        if (runIdRef.current !== runId) return;
        switch (event.event) {
          case "meta": {
            cachedFromMeta = Boolean(event.data.cached);
            const lessonId = event.data.lessonId;
            setLesson((previous) =>
              previous ? { ...previous, id: lessonId, cached: cachedFromMeta } : previous,
            );
            break;
          }
          case "progress": {
            setGeneration((previous) => ({
              ...previous,
              status:
                previous.status === "diagram-failed"
                  ? previous.status
                  : event.data.stage === "planning"
                    ? "planning"
                    : "building",
              stages: applyGenerationProgress(previous.stages, event.data),
            }));
            break;
          }
          case "plan-ready": {
            planReceived = true;
            const plan: LessonPlan = event.data.plan;
            setLesson((previous) => (previous ? { ...previous, plan } : previous));
            setGeneration((previous) => ({
              ...previous,
              status:
                previous.status === "diagram-failed" ? previous.status : "building",
              stages: previous.stages.map((stage) => {
                if (stage.id === "planning") return { ...stage, status: "done", note: undefined };
                if (stage.id === "building" && stage.status === "pending") {
                  return { ...stage, status: "current" };
                }
                return stage;
              }),
            }));
            break;
          }
          case "answer-plan": {
            const turnId = `turn-${Date.now()}`;
            setStreamingTurnIndex(event.data.turnIndex);
            setAnswerStreaming(true);
            setLesson((previous) =>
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
            break;
          }
          case "answer-delta": {
            setLesson((previous) =>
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
          }
          case "scene-ready": {
            sceneReceived = true;
            const lessonId = event.data.lessonId;
            setLesson((previous) => {
              const base = previous ?? draftLesson(topic);
              return {
                ...base,
                id: lessonId,
                positioned: event.data.positioned,
                cached: cachedFromMeta,
              };
            });
            setGeneration((previous) => ({
              ...previous,
              status:
                previous.status === "diagram-failed" ? previous.status : "building",
            }));
            setSceneRevision((value) => value + 1);
            break;
          }
          case "diagram-error": {
            diagramErrorReceived = true;
            setGeneration((previous) => ({
              ...previous,
              status: "diagram-failed",
              diagramError: event.data.message,
            }));
            break;
          }
          case "answer-done": {
            answerCompleted = true;
            setAnswerStreaming(false);
            setStreamingTurnIndex(null);
            setAnswerError(null);
            setLesson((previous) =>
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
          }
          case "error": {
            if (event.data.scope === "answer") {
              answerFailed = true;
              setAnswerStreaming(false);
              setStreamingTurnIndex(null);
              setAnswerError(event.data.message);
            } else {
              generationErrorEmitted = true;
              setAnswerStreaming(false);
              setStreamingTurnIndex(null);
              setGeneration((previous) => ({
                ...previous,
                status: "error",
                error: {
                  topic,
                  message: event.data.message,
                  code: event.data.code,
                  retryable: event.data.retryable ?? true,
                },
              }));
            }
            break;
          }
          case "done": {
            if (generationErrorEmitted) break;
            const wasSaved = Boolean(event.data.saved) && !event.data.diagramFailed;
            const lessonId = event.data.lessonId;
            setLesson((previous) =>
              previous
                ? {
                    ...previous,
                    id: lessonId,
                    saved: wasSaved,
                    cached: cachedFromMeta,
                  }
                : previous,
            );
            if (wasSaved) {
              setSavedVersion((value) => value + 1);
              if (pathMode === "creating") {
                onPathChangeRef.current?.(`/lessons/${lessonId}`);
              }
            }
            break;
          }
          default:
            break;
        }
      });

      if (runIdRef.current !== runId || controller.signal.aborted) return;

      if (!sceneReceived && !diagramErrorReceived && !generationErrorEmitted) {
        setAnswerStreaming(false);
        setStreamingTurnIndex(null);
        const message = planReceived
          ? "The lesson stream ended before the diagram was ready. Please try again."
          : "The scene stream ended before a diagram was ready. Please try again.";
        setGeneration((previous) => ({
          ...previous,
          status: "error",
          error: { topic, message, code: "empty_stream", retryable: true },
        }));
        return;
      }

      if ((sceneReceived || diagramErrorReceived) && !answerCompleted && !answerFailed) {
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

      if (sceneReceived || diagramErrorReceived) {
        if (!answerCompleted) {
          setAnswerStreaming(false);
          setStreamingTurnIndex(null);
          setAnswerError(message);
        }
        return;
      }

      setAnswerStreaming(false);
      setStreamingTurnIndex(null);
      setGeneration((previous) => ({
        ...previous,
        status: "error",
        error: {
          topic,
          message,
          code: error instanceof LessonHttpError ? "request_failed" : "network",
          retryable: true,
        },
      }));
    }
  }

  function startFollowUp(questionRaw: string) {
    const cleanQuestion = questionRaw.trim();
    const currentLesson = lesson;
    if (
      readOnly ||
      !currentLesson ||
      cleanQuestion.length < 3 ||
      followUpPending ||
      answerStreaming
    ) {
      return;
    }

    cancelFollowUpInternal();
    const controller = new AbortController();
    followUpAbortRef.current = controller;
    const lessonIdAtStart = currentLesson.id;
    const previousPlan = currentLesson.plan ?? null;
    let pendingPlan: LessonPlan | null = previousPlan;
    let targetLessonId = lessonIdAtStart;
    let turnIndex = currentLesson.turns.length;
    let completed = false;
    let failed = false;

    setFollowUpPending(true);
    setFollowUpError(null);
    setFollowUpProgress("Planning the update");
    setLastFollowUpQuestion(cleanQuestion);

    const restoreAfterFailure = () => {
      setLesson((previous) =>
        previous
          ? {
              ...previous,
              plan: previousPlan,
              turns: removeIncompleteTurn(previous.turns, turnIndex),
            }
          : previous,
      );
    };

    void (async () => {
      try {
        const response = await postFollowUpStream(lessonIdAtStart, cleanQuestion, controller.signal);
        await consumeLessonStream(response, (event) => {
          if (controller.signal.aborted) return;
          switch (event.event) {
            case "meta":
              targetLessonId = event.data.lessonId;
              break;
            case "progress":
              setFollowUpProgress(event.data.message);
              break;
            case "plan-ready": {
              pendingPlan = event.data.plan;
              setLesson((previous) => (previous ? { ...previous, plan: pendingPlan } : previous));
              break;
            }
            case "scene-ready":
              setLesson((previous) =>
                previous ? { ...previous, positioned: event.data.positioned } : previous,
              );
              setSceneRevision((value) => value + 1);
              break;
            case "answer-plan": {
              turnIndex = event.data.turnIndex;
              const turnId = `turn-${Date.now()}`;
              setStreamingTurnIndex(turnIndex);
              setFollowUpProgress(null);
              setLesson((previous) =>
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
              setLesson((previous) =>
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
              setLesson((previous) =>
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
              setFollowUpProgress(null);
              setFollowUpError(event.data.message);
              restoreAfterFailure();
              break;
            case "done": {
              if (failed || !completed) break;
              const wasSaved = Boolean(event.data.saved) && !event.data.diagramFailed;
              const derived = targetLessonId !== lessonIdAtStart;
              setLesson((previous) => {
                if (!previous) return previous;
                const nextId = !derived || wasSaved ? targetLessonId : previous.id;
                return {
                  ...previous,
                  id: nextId,
                  plan: pendingPlan,
                  saved: wasSaved,
                  isExample: derived && wasSaved ? false : previous.isExample,
                };
              });
              if (wasSaved) {
                setSavedVersion((value) => value + 1);
                if (derived || pathMode === "creating") {
                  onPathChangeRef.current?.(`/lessons/${targetLessonId}`);
                }
              }
              setShareState({ status: "idle" });
              break;
            }
            default:
              break;
          }
        });

        if (controller.signal.aborted) return;
        if (!completed && !failed) {
          setFollowUpError(
            "The follow-up stream ended before the answer finished. Please try again.",
          );
          restoreAfterFailure();
        }
      } catch (error) {
        if (controller.signal.aborted || completed) return;
        setFollowUpError(
          error instanceof LessonHttpError
            ? error.message
            : "Could not reach the server. Check your connection and try again.",
        );
        restoreAfterFailure();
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

  async function share() {
    if (!lesson || readOnly || lesson.id === "pending") return;
    if (shareState.status === "loading") return;
    setShareState({ status: "loading" });
    try {
      const { shareId, path } = await shareLesson(lesson.id);
      const url = `${window.location.origin}${path}`;
      try {
        await navigator.clipboard?.writeText(url);
      } catch {
        // Clipboard access can be denied; the URL stays visible to copy.
      }
      setLesson((previous) => (previous ? { ...previous, shareId } : previous));
      setShareState({ status: "copied", url });
    } catch (error) {
      setShareState({
        status: "error",
        message:
          error instanceof Error ? error.message : "Could not create a share link right now.",
      });
    }
  }

  // Auto-start once for /new; Strict Mode's setup→cleanup→setup starts cleanly
  // because the cleanup aborts the first run before the second begins.
  const startGenerationRef = useRef(startGeneration);
  startGenerationRef.current = startGeneration;
  const cancelGenerationRef = useRef(cancelGenerationInternal);
  cancelGenerationRef.current = cancelGenerationInternal;
  const autoStartRef = useRef(autoStart);
  autoStartRef.current = autoStart;
  const autoKey = autoStart ? `${autoStart.template}\u0000${autoStart.topic}` : null;
  useEffect(() => {
    if (!autoKey) return;
    const start = autoStartRef.current;
    if (!start) return;
    void startGenerationRef.current(start.topic, start.template);
    return () => {
      cancelGenerationRef.current();
    };
  }, [autoKey]);

  useEffect(() => {
    return () => {
      runIdRef.current += 1;
      abortRef.current?.abort();
      followUpAbortRef.current?.abort();
    };
  }, []);

  const answer: AnswerViewState = {
    initialStreaming: answerStreaming,
    initialError: answerError,
    followUpPending,
    followUpError,
    followUpProgress,
    lastFollowUpQuestion,
    streamingTurnIndex,
    onFollowUp: startFollowUp,
    onRetryInitialAnswer: () => {
      const topic = lesson?.topic ?? generation.topic;
      if (topic) void startGeneration(topic, generation.template);
    },
    onRetryFollowUp: () => {
      if (lastFollowUpQuestion) void startFollowUp(lastFollowUpQuestion);
    },
  };

  return {
    lesson,
    answer,
    generation,
    shareState,
    sceneRevision,
    savedVersion,
    actions: {
      startGeneration: (topic, template) => {
        void startGeneration(topic, template);
      },
      cancelGeneration: cancelGenerationInternal,
      startFollowUp: (question) => {
        void startFollowUp(question);
      },
      share: () => share(),
    },
  };
}
