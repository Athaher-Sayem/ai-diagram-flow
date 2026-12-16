"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { EmptyState } from "@/components/EmptyState";
import { GeneratingView } from "@/components/GeneratingView";
import { GenerationErrorView } from "@/components/GenerationErrorView";
import { HistoryPanel } from "@/components/HistoryPanel";
import { PromptForm } from "@/components/PromptForm";
import { SiteHeader } from "@/components/SiteHeader";
import { PlayerClock } from "@/components/theater/PlayerClock";
import { PlayerProvider } from "@/components/theater/PlayerProvider";
import { PlayerSession } from "@/components/theater/PlayerSession";
import {
  consumeLessonStream,
  LessonHttpError,
  postLessonStream,
} from "@/lib/client/lesson-stream";
import {
  applyGenerationProgress,
  createGenerationStages,
  type GenerationStage,
} from "@/lib/client/generation-stages";
import type { ExampleId } from "@/lib/exampleTopics";
import type { ClientLesson, ExampleLesson } from "@/lib/lessons/types";
import { buildTimeline } from "@/lib/player/timeline";

type AppMode = "empty" | "history" | "generating" | "playing" | "error";

type GenerationErrorState = {
  topic: string;
  message: string;
  code?: string;
  retryable?: boolean;
};

export function TheaterApp({ examples }: { examples: ExampleLesson[] }) {
  const [mode, setMode] = useState<AppMode>("empty");
  const [draft, setDraft] = useState("");
  const [activeLesson, setActiveLesson] = useState<ClientLesson | null>(null);
  const [generatingTopic, setGeneratingTopic] = useState("");
  const [stages, setStages] = useState<GenerationStage[]>(() => createGenerationStages());
  const [generationError, setGenerationError] = useState<GenerationErrorState | null>(null);
  const [historyReturn, setHistoryReturn] = useState<AppMode>("empty");
  const [sceneRevision, setSceneRevision] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const runIdRef = useRef(0);

  const timings = useMemo(
    () => (activeLesson ? buildTimeline(activeLesson.positioned.scene) : []),
    [activeLesson],
  );

  const showCompactPrompt = mode === "generating" || mode === "playing";

  // Stop any in-flight generation when the app unmounts.
  useEffect(() => {
    return () => {
      runIdRef.current += 1;
      abortRef.current?.abort();
    };
  }, []);

  // Opening a lesson or the history view from lower on the page should bring
  // the theater header back into view.
  useEffect(() => {
    if (mode === "playing" || mode === "generating" || mode === "error" || mode === "history") {
      window.scrollTo(0, 0);
    }
  }, [mode, sceneRevision]);

  function cancelActiveGeneration() {
    runIdRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
  }

  function newLesson() {
    cancelActiveGeneration();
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
    const controller = new AbortController();
    abortRef.current = controller;
    const runId = runIdRef.current + 1;
    runIdRef.current = runId;

    setDraft(value);
    setGeneratingTopic(value);
    setStages(createGenerationStages());
    setGenerationError(null);
    setMode("generating");

    let sceneReceived = false;
    let failureReceived = false;

    void (async () => {
      try {
        const response = await postLessonStream(value, controller.signal);
        await consumeLessonStream(response, (event) => {
          if (runIdRef.current !== runId) return;

          switch (event.event) {
            case "progress":
              setStages((previous) => applyGenerationProgress(previous, event.data));
              break;

            case "scene-ready": {
              sceneReceived = true;
              const lesson: ClientLesson = {
                id: event.data.lessonId,
                topic: value,
                material: null,
                positioned: event.data.positioned,
                turns: [],
                isExample: false,
                saved: false,
                cached: false,
              };
              setGenerationError(null);
              setActiveLesson(lesson);
              setSceneRevision((revision) => revision + 1);
              setMode("playing");
              break;
            }

            case "diagram-error":
              failureReceived = true;
              setGenerationError({
                topic: value,
                message: event.data.message,
                code: "diagram_validation",
                retryable: true,
              });
              setMode("error");
              break;

            case "error":
              if (event.data.scope === "generation") {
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

            default:
              break;
          }
        });

        if (
          runIdRef.current === runId &&
          !sceneReceived &&
          !failureReceived &&
          !controller.signal.aborted
        ) {
          setGenerationError({
            topic: value,
            message: "The scene stream ended before a diagram was ready. Please try again.",
            code: "empty_stream",
            retryable: true,
          });
          setMode("error");
        }
      } catch (error) {
        if (runIdRef.current !== runId || controller.signal.aborted) return;
        if (sceneReceived) return;

        setGenerationError({
          topic: value,
          message:
            error instanceof LessonHttpError
              ? error.message
              : "Could not reach the server. Check your connection and try again.",
          code: error instanceof LessonHttpError ? "request_failed" : "network",
          retryable: true,
        });
        setMode("error");
      }
    })();
  }

  function cancelGeneration() {
    cancelActiveGeneration();
    setGenerationError(null);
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
    setGenerationError(null);
    setActiveLesson(null);
    setDraft(topic);
    setMode("empty");
  }

  function openHistory() {
    if (mode !== "history") setHistoryReturn(mode);
    setMode("history");
  }

  function closeHistory() {
    if (historyReturn === "playing" && activeLesson) {
      setMode("playing");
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

  return (
    <div className="phase-one-app">
      <SiteHeader
        onHome={newLesson}
        onHistory={openHistory}
        historyActive={mode === "history"}
        historyCount={0}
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
            entries={[]}
            onSelect={() => setMode("empty")}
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

        {mode === "playing" && activeLesson ? (
          <PlayerProvider
            key={`${activeLesson.id}:${sceneRevision}`}
            lessonKey={activeLesson.id}
            timings={timings}
          >
            <PlayerClock />
            <PlayerSession lesson={activeLesson} onNewTopic={newLesson} />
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
