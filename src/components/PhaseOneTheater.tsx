"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "@/components/EmptyState";
import {
  DEFAULT_GENERATION_STAGES,
  GeneratingView,
  type GenerationStage,
} from "@/components/GeneratingView";
import { HistoryPanel } from "@/components/HistoryPanel";
import { PreviewSwitcher, type PreviewState } from "@/components/PreviewSwitcher";
import { PromptForm } from "@/components/PromptForm";
import { SiteHeader } from "@/components/SiteHeader";
import { PreviewAnswer } from "@/components/phase-one/PreviewAnswer";
import { PreviewInspector } from "@/components/phase-one/PreviewInspector";
import { PreviewStage } from "@/components/phase-one/PreviewStage";
import { PreviewTransport } from "@/components/phase-one/PreviewTransport";
import { EXAMPLE_TOPICS, SAMPLE_HISTORY, type ExampleId } from "@/lib/exampleTopics";

const STATIC_STAGES: GenerationStage[] = DEFAULT_GENERATION_STAGES.map((stage) => {
  if (stage.id === "planning") return { ...stage, status: "done", note: "12-step path" };
  if (stage.id === "building") return { ...stage, status: "done", note: "Scene drafted" };
  if (stage.id === "checking") return { ...stage, status: "current", note: "Checking references" };
  return stage;
});

const WORKSPACE_META = "Architecture · 12 steps · Hand-built example";

export function PhaseOneTheater() {
  const [preview, setPreview] = useState<PreviewState>("empty");
  const [historyReturn, setHistoryReturn] = useState<PreviewState>("empty");
  const [draft, setDraft] = useState("");
  const [topic, setTopic] = useState("");

  const showCompactPrompt =
    preview === "generating" ||
    preview === "playing" ||
    preview === "finished" ||
    preview === "error";

  const workspaceTopic = topic.trim() || "Redis caching: why it needs a URL, a connection, and a fallback";

  function startGeneration() {
    const value = draft.trim();
    if (!value) return;
    setTopic(value);
    setPreview("generating");
  }

  function selectExample(id: ExampleId) {
    const example = EXAMPLE_TOPICS.find((item) => item.id === id);
    if (!example) return;
    setTopic(example.title);
    setDraft(example.title);
    setPreview("playing");
  }

  function openHistory() {
    if (preview !== "history") setHistoryReturn(preview);
    setPreview("history");
  }

  function closeHistory() {
    setPreview(historyReturn === "history" ? "empty" : historyReturn);
  }

  function newLesson() {
    setPreview("empty");
    setDraft("");
    setTopic("");
  }

  function playOrPause() {
    setPreview(preview === "finished" ? "playing" : "finished");
  }

  function explainSelectedStep() {
    document.getElementById("written-answer")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className="phase-one-app">
      <SiteHeader
        onHome={() => setPreview("empty")}
        onHistory={openHistory}
        historyActive={preview === "history"}
        historyCount={SAMPLE_HISTORY.length}
      >
        {showCompactPrompt ? (
          <PromptForm
            variant="compact"
            value={draft}
            onChange={setDraft}
            onSubmit={startGeneration}
            disabled={preview === "generating"}
            submitLabel={preview === "generating" ? "Working" : "Go"}
          />
        ) : null}
      </SiteHeader>

      <main id="main-content" className="site-shell phase-one-main">
        {preview === "empty" ? (
          <EmptyState
            value={draft}
            onChange={setDraft}
            onSubmit={startGeneration}
            onSelectExample={selectExample}
          />
        ) : null}

        {preview === "history" ? (
          <HistoryPanel
            entries={SAMPLE_HISTORY}
            onSelect={() => setPreview("playing")}
            onClose={closeHistory}
            onNew={newLesson}
          />
        ) : null}

        {preview === "generating" ? (
          <GeneratingView
            topic={topic || "Redis caching"}
            stages={STATIC_STAGES}
            onCancel={newLesson}
          />
        ) : null}

        {preview === "playing" || preview === "finished" || preview === "error" ? (
          <>
            <div className="workspace-top">
              <div className="workspace-bar">
                <div className="workspace-topic">
                  <p className="workspace-topic-title" title={workspaceTopic}>
                    {workspaceTopic}
                  </p>
                  <p className="workspace-topic-meta">{WORKSPACE_META}</p>
                </div>
                <div className="workspace-actions">
                  <button type="button" className="btn btn-outline" onClick={newLesson}>
                    <Plus size={16} aria-hidden="true" />
                    New topic
                  </button>
                </div>
              </div>
            </div>

            <div className="theater-layout">
              <PreviewStage
                state={preview}
                onRetry={() => setPreview("generating")}
                onReplay={() => setPreview("playing")}
                onExplain={explainSelectedStep}
              />
              <PreviewInspector highlightCode={preview !== "error"} />
              <PreviewTransport
                state={preview}
                onPrev={() => setPreview("playing")}
                onPlayPause={playOrPause}
                onNext={() => setPreview("finished")}
                onRestart={() => setPreview("playing")}
              />
            </div>

            <PreviewAnswer
              state={preview}
              onRetryDiagram={() => setPreview("generating")}
            />
          </>
        ) : null}
      </main>

      <footer className="site-shell site-footer phase-one-footer">
        <span>
          Scenes are validated scripts rendered by our own stage — never AI-drawn SVG or HTML.
        </span>
        <span>
          Built with <code>Next.js</code> · <code>React Flow</code> · <code>Motion</code>
        </span>
      </footer>

      <PreviewSwitcher state={preview} onChange={setPreview} />
    </div>
  );
}
