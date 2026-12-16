"use client";

import { Minimize2, Plus, Share2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  WrittenAnswerPanel,
  type AnswerViewState,
} from "@/components/answer/WrittenAnswerPanel";
import { computePlayerView } from "@/lib/player/engine";
import type { ClientLesson } from "@/lib/lessons/types";
import { getStepPackets } from "@/lib/scene/schema";
import { InspectorPanel } from "./InspectorPanel";
import { usePlayerApi, usePlayerStore } from "./PlayerProvider";
import { StageCanvas } from "./StageCanvas";
import { TransportBar } from "./TransportBar";

type PlayerSessionProps = {
  lesson: ClientLesson;
  onNewTopic: () => void;
  answer: AnswerViewState;
  isTheater?: boolean;
  onToggleTheater?: () => void;
  /** Shared-link view: hides follow-ups and mutations. */
  readOnly?: boolean;
};

type ShareState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "copied"; url: string }
  | { status: "error"; message: string };

export function PlayerSession({
  lesson,
  onNewTopic,
  answer,
  isTheater = false,
  onToggleTheater,
  readOnly = false,
}: PlayerSessionProps) {
  const api = usePlayerApi();
  const positioned = lesson.positioned;
  const scene = positioned.scene;
  const state = usePlayerStore((store) => store.state);
  const timings = usePlayerStore((store) => store.timings);
  const view = useMemo(() => computePlayerView(state, scene, timings), [state, scene, timings]);
  const sessionRef = useRef<HTMLDivElement>(null);
  const exitButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [shareState, setShareState] = useState<ShareState>({ status: "idle" });

  async function shareLesson() {
    if (shareState.status === "loading") return;
    setShareState({ status: "loading" });
    try {
      const response = await fetch(`/api/lessons/${encodeURIComponent(lesson.id)}/share`, {
        method: "POST",
      });
      const data = (await response.json().catch(() => null)) as
        | { path?: string; error?: { message?: string } }
        | null;
      if (!response.ok || !data?.path) {
        throw new Error(data?.error?.message ?? "Could not create a share link right now.");
      }
      const url = `${window.location.origin}${data.path}`;
      try {
        await navigator.clipboard?.writeText(url);
      } catch {
        // Clipboard permission can be denied; the URL stays visible to copy.
      }
      setShareState({ status: "copied", url });
    } catch (error) {
      setShareState({
        status: "error",
        message: error instanceof Error ? error.message : "Could not create a share link right now.",
      });
    }
  }

  // Focus management for theater mode: move focus into the dialog when it
  // opens and give it back to the control that opened it when it closes.
  useEffect(() => {
    if (isTheater) {
      const active = document.activeElement;
      previousFocusRef.current =
        active instanceof HTMLElement && active !== document.body ? active : null;
      exitButtonRef.current?.focus();
    } else {
      const previous = previousFocusRef.current;
      previousFocusRef.current = null;
      if (previous?.isConnected) previous.focus();
    }
  }, [isTheater]);

  const dotActive = state.status === "playing" && !view.finished;
  const chromeStatus = view.showTitle
    ? "Opening"
    : view.finished
      ? "Recap"
      : `Step ${view.stepNumber} of ${view.totalSteps}`;
  const meta = [
    scene.template,
    `${scene.steps.length} steps`,
    readOnly ? "Shared lesson" : lesson.isExample ? "Hand-built example" : "AI lesson",
    !readOnly && lesson.cached ? "From cache" : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const activeStepId =
    view.cursor >= 0 ? (scene.steps[view.cursor]?.id ?? null) : null;

  const announcement = view.showTitle
    ? `Title shot. ${scene.title}. ${scene.steps.length} steps, ${scene.nodes.length} blocks.`
    : view.finished
      ? `Scene complete. ${scene.title}.`
      : view.currentStep
        ? `Step ${view.stepNumber} of ${view.totalSteps}: ${view.currentStep.title}. ${view.currentStep.narration} Why: ${view.currentStep.why}`
        : "";

  // Global player shortcuts. Space/arrows are ignored while a control,
  // block, slider or text field has focus so native keyboard behavior wins.
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const editable = Boolean(
        target?.closest(
          'input:not([type="range"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]), textarea, select, [contenteditable="true"]',
        ),
      );
      if (editable || event.altKey || event.ctrlKey || event.metaKey) return;

      const key = event.key;

      if (key === "f" || key === "F") {
        if (!onToggleTheater) return;
        event.preventDefault();
        onToggleTheater();
        return;
      }

      if (key === "Escape") {
        if (isTheater && onToggleTheater) {
          event.preventDefault();
          onToggleTheater();
          return;
        }
        const current = api.getState();
        if (current.state.selectedNodeId) {
          event.preventDefault();
          current.clearSelectedNode();
        }
        return;
      }

      if (key === "Tab" && isTheater) {
        const root = sessionRef.current;
        if (!root) return;
        const focusables = Array.from(
          root.querySelectorAll<HTMLElement>(
            'button:not([disabled]), a[href], input:not([disabled]), [tabindex="0"]',
          ),
        ).filter((element) => element.offsetParent !== null);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const activeElement = document.activeElement as HTMLElement | null;
        if (event.shiftKey) {
          if (activeElement === first || !root.contains(activeElement)) {
            event.preventDefault();
            last.focus();
          }
        } else if (activeElement === last || !root.contains(activeElement)) {
          event.preventDefault();
          first.focus();
        }
        return;
      }

      const onControl = target?.closest(
        'button, a, input, textarea, select, [role="button"], [role="slider"], [contenteditable="true"]',
      );
      if (onControl) return;

      if (key === " " || event.code === "Space") {
        event.preventDefault();
        api.getState().togglePlay();
      } else if (key === "ArrowLeft") {
        event.preventDefault();
        api.getState().prev();
      } else if (key === "ArrowRight") {
        event.preventDefault();
        api.getState().next();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [api, isTheater, onToggleTheater]);

  function jumpToStep(stepIndex: number) {
    api.getState().scrubTo(stepIndex);
  }

  return (
    <div
      ref={sessionRef}
      className={`player-session ${isTheater ? "is-theater" : ""}`}
      data-testid="player-session"
      role={isTheater ? "dialog" : undefined}
      aria-modal={isTheater ? true : undefined}
      aria-label={isTheater ? "Theater mode" : undefined}
    >
      <div
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="sr-step-announcement"
      >
        {announcement}
      </div>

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
                  <p>
                    Active blocks:{" "}
                    {step.activeNodes
                      .map((id) => scene.nodes.find((node) => node.id === id)?.label ?? id)
                      .join(", ")}
                    .
                  </p>
                ) : null}
                {packets.length > 0 ? (
                  <p>
                    Packets: {packets.map((packet) => `${packet.label} (${packet.type})`).join(", ")}.
                  </p>
                ) : null}
                {step.visual ? (
                  <p>
                    Visual detail: {step.visual.title}.
                    {step.visual.note ? ` ${step.visual.note}` : ""}
                  </p>
                ) : null}
                {step.code ? <p>Code file: {step.code.file}.</p> : null}
                {step.failedNodes?.length || step.failedEdges?.length ? (
                  <p>This step includes a failure state.</p>
                ) : null}
              </li>
            );
          })}
        </ol>
      </div>

      {isTheater ? (
        <button
          ref={exitButtonRef}
          type="button"
          className="btn btn-outline theater-exit"
          onClick={onToggleTheater}
          aria-label="Exit theater mode"
          aria-keyshortcuts="Escape F"
        >
          <Minimize2 size={16} aria-hidden="true" />
          Exit theater
        </button>
      ) : null}

      <div className="workspace-top">
        <div className="workspace-bar">
          <div className="workspace-topic">
            <p className="workspace-topic-title" title={lesson.topic}>
              {lesson.topic}
            </p>
            <p className="workspace-topic-meta">{meta}</p>
          </div>
          <div className="workspace-actions">
            {!readOnly && lesson.saved ? (
              <button
                type="button"
                className="btn btn-outline"
                onClick={shareLesson}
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
            {readOnly ? (
              <Link className="btn btn-outline" href="/">
                <Plus size={16} aria-hidden="true" />
                New topic
              </Link>
            ) : (
              <button type="button" className="btn btn-outline" onClick={onNewTopic}>
                <Plus size={16} aria-hidden="true" />
                New topic
              </button>
            )}
            {shareState.status === "copied" ? (
              <span className="share-status" role="status">
                Share link ready: <code>{shareState.url}</code>
              </span>
            ) : null}
            {shareState.status === "error" ? (
              <span className="share-status is-error" role="alert">
                {shareState.message}
              </span>
            ) : null}
          </div>
        </div>
      </div>

      <div className="theater-layout">
        <section className="panel stage-panel" aria-label="Theater stage">
          <div className="stage-chrome">
            <span className="stage-chrome-left">
              <span className={`stage-dot ${dotActive ? "" : "is-paused"}`} aria-hidden="true" />
              <span className="stage-label">
                Theater stage · <strong>{chromeStatus}</strong>
              </span>
            </span>
            <span className="template-chip">{scene.template}</span>
          </div>

          <div className="stage-surface">
            <span className="stage-frame-corner tl" aria-hidden="true" />
            <span className="stage-frame-corner bl" aria-hidden="true" />
            <div className="stage-content">
              <StageCanvas positioned={positioned} />
            </div>
          </div>
        </section>

        <InspectorPanel
          step={view.currentStep}
          stepNumber={view.stepNumber}
          settled={view.settled}
        />

        <TransportBar
          positioned={positioned}
          isTheater={isTheater}
          onToggleTheater={onToggleTheater}
        />
      </div>

      <WrittenAnswerPanel
        lesson={{
          id: lesson.id,
          topic: lesson.topic,
          turns: lesson.turns,
          isExample: lesson.isExample ?? false,
          saved: lesson.saved ?? false,
        }}
        scene={scene}
        activeStepId={activeStepId}
        answer={answer}
        onJumpToStep={jumpToStep}
        allowFollowUps={!readOnly}
      />
    </div>
  );
}
