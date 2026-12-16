"use client";

import { useEffect, useMemo, useState } from "react";
import { EmptyState } from "@/components/EmptyState";
import {
  GeneratingView,
  type GenerationStage,
} from "@/components/GeneratingView";
import { HistoryPanel } from "@/components/HistoryPanel";
import { PromptForm } from "@/components/PromptForm";
import { SiteHeader } from "@/components/SiteHeader";
import { PlayerClock } from "@/components/theater/PlayerClock";
import { PlayerProvider } from "@/components/theater/PlayerProvider";
import { PlayerSession } from "@/components/theater/PlayerSession";
import type { ExampleId } from "@/lib/exampleTopics";
import type { ClientLesson, ExampleLesson } from "@/lib/lessons/types";
import { buildTimeline } from "@/lib/player/timeline";

type AppMode = "empty" | "history" | "generating" | "playing";

/** Temporary placeholder until the generation route is connected in Phase 3. */
const PENDING_GENERATION_STAGES: GenerationStage[] = [
  {
    id: "generation",
    label: "Live AI generation is connected in the next build step",
    status: "pending",
  },
];

export function TheaterApp({ examples }: { examples: ExampleLesson[] }) {
  const [mode, setMode] = useState<AppMode>("empty");
  const [draft, setDraft] = useState("");
  const [activeLesson, setActiveLesson] = useState<ClientLesson | null>(null);
  const [generatingTopic, setGeneratingTopic] = useState("");
  const [historyReturn, setHistoryReturn] = useState<AppMode>("empty");
  const [sceneRevision, setSceneRevision] = useState(0);

  const timings = useMemo(
    () => (activeLesson ? buildTimeline(activeLesson.positioned.scene) : []),
    [activeLesson],
  );

  const showCompactPrompt = mode === "generating" || mode === "playing";

  // Selecting an example card near the bottom of the page should not leave the
  // stage header scrolled out of view when the theater mounts.
  useEffect(() => {
    if (mode === "playing" || mode === "generating" || mode === "history") {
      window.scrollTo(0, 0);
    }
  }, [mode, sceneRevision]);

  function newLesson() {
    setMode("empty");
    setActiveLesson(null);
    setDraft("");
    setGeneratingTopic("");
    setSceneRevision(0);
  }

  function selectExample(exampleId: ExampleId) {
    const example = examples.find((item) => item.exampleId === exampleId);
    if (!example) return;
    setActiveLesson(example.lesson);
    setDraft(example.lesson.topic);
    setSceneRevision((value) => value + 1);
    setMode("playing");
  }

  function startGeneration() {
    const value = draft.trim();
    if (!value) return;
    setGeneratingTopic(value);
    setMode("generating");
  }

  function cancelGeneration() {
    setMode(activeLesson ? "playing" : "empty");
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
            stages={PENDING_GENERATION_STAGES}
            headline="Scene generation is coming next"
            onCancel={cancelGeneration}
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
