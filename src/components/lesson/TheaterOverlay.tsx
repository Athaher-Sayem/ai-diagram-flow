"use client";

import { Minimize2 } from "lucide-react";
import { useEffect, useRef } from "react";
import { TransportBar } from "@/components/theater/TransportBar";
import { StageCanvas } from "@/components/theater/StageCanvas";
import { usePlayerStore } from "@/components/theater/PlayerProvider";
import { computePlayerView } from "@/lib/player/engine";
import type { PositionedScene } from "@/lib/scene/layout";

/**
 * Fullscreen daylight theater mode: focus-trapped dialog, focused stage,
 * transport and current-step notes. Escape/F are handled by lesson shortcuts.
 */
export function TheaterOverlay({
  positioned,
  onExit,
}: {
  positioned: PositionedScene;
  onExit: () => void;
}) {
  const state = usePlayerStore((store) => store.state);
  const timings = usePlayerStore((store) => store.timings);
  const view = computePlayerView(state, positioned.scene, timings);
  const rootRef = useRef<HTMLDivElement>(null);
  const exitRef = useRef<HTMLButtonElement>(null);
  const onExitRef = useRef(onExit);

  useEffect(() => {
    const previous =
      document.activeElement instanceof HTMLElement && document.activeElement !== document.body
        ? document.activeElement
        : null;
    exitRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Tab") return;
      const root = rootRef.current;
      if (!root) return;
      const focusables = Array.from(
        root.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]',
        ),
      ).filter((element) => element.offsetParent !== null);
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (event.shiftKey) {
        if (active === first || !root.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !root.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      if (previous?.isConnected) previous.focus();
    };
  }, []);

  const step = view.currentStep;
  const kicker = view.showTitle
    ? `Intro · ${positioned.scene.steps.length} steps`
    : view.finished
      ? "Recap"
      : `Step ${view.stepNumber} of ${view.totalSteps}`;

  return (
    <div
      ref={rootRef}
      className="theater-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Theater mode"
      data-testid="theater-overlay"
      onKeyDown={(event) => {
        if (event.key === "Escape") onExitRef.current();
      }}
    >
      <header className="theater-top">
        <div className="theater-top-copy">
          <p className="eyebrow">Theater mode · {positioned.scene.template}</p>
          <p className="theater-top-title">{positioned.scene.title}</p>
        </div>
        <button
          ref={exitRef}
          type="button"
          className="btn btn-outline"
          aria-label="Exit theater mode"
          aria-keyshortcuts="Escape F"
          onClick={onExit}
        >
          <Minimize2 size={16} aria-hidden="true" />
          Exit theater
        </button>
      </header>

      <div className="theater-body">
        <div className="theater-stage-panel">
          <div className="theater-stage-canvas">
            <StageCanvas
              positioned={positioned}
              mode="theater"
              visualOverlay
              caption={undefined}
            />
          </div>
        </div>

        <aside className="theater-side panel" aria-label="Current step notes">
          <p className="step-kicker">
            <strong>{kicker}</strong>
          </p>
          <h2 className="step-title">
            {view.showTitle ? positioned.scene.title : (step?.title ?? positioned.scene.title)}
          </h2>
          <p className="step-narration">
            {view.showTitle
              ? "The stage is about to begin — press Play to run the lesson from the title shot."
              : view.finished
                ? "That's the whole trip. Replay the scene or exit to keep reading and ask follow-ups."
                : (step?.narration ?? "")}
          </p>
          {step && !view.showTitle && !view.finished ? (
            <div className="theater-why panel-soft">
              <p className="eyebrow">Why it matters</p>
              <p className="why-step">{step.why}</p>
              {step.code ? (
                <p className="theater-code-file">
                  Code: <code>{step.code.file}</code>
                </p>
              ) : null}
            </div>
          ) : null}
          <p className="theater-hint">
            Drag to pan the stage · <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + wheel or the +/− controls to zoom ·
            <kbd>R</kbd> recenters · <kbd>Esc</kbd> exits
          </p>
        </aside>
      </div>

      <div className="theater-transport">
        <TransportBar positioned={positioned} isTheater onToggleTheater={onExit} />
      </div>
    </div>
  );
}
