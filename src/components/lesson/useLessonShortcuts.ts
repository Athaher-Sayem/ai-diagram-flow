"use client";

import { useEffect, useRef } from "react";
import { usePlayerApi } from "@/components/theater/PlayerProvider";

export type LessonShortcutOptions = {
  theaterOpen: boolean;
  onToggleTheater: () => void;
  onExitTheater: () => void;
  onPrevChapter: () => void;
  onNextChapter: () => void;
};

/**
 * Global lesson keyboard shortcuts: Space play/pause, ←/→ steps, R recenter,
 * F theater, Esc exit theater/popover, [ ] previous/next chapter. Editable
 * fields and focused controls keep their native key behavior.
 */
export function useLessonShortcuts({
  theaterOpen,
  onToggleTheater,
  onExitTheater,
  onPrevChapter,
  onNextChapter,
}: LessonShortcutOptions): void {
  const api = usePlayerApi();
  const optionsRef = useRef({
    theaterOpen,
    onToggleTheater,
    onExitTheater,
    onPrevChapter,
    onNextChapter,
  });
  useEffect(() => {
    optionsRef.current = {
      theaterOpen,
      onToggleTheater,
      onExitTheater,
      onPrevChapter,
      onNextChapter,
    };
  });

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const target = event.target instanceof HTMLElement ? event.target : null;
      const editable = Boolean(
        target?.closest(
          'input:not([type="range"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]), textarea, select, [contenteditable="true"]',
        ),
      );
      if (editable || event.altKey || event.ctrlKey || event.metaKey) return;
      const options = optionsRef.current;
      const key = event.key;

      if (key === "f" || key === "F") {
        event.preventDefault();
        options.onToggleTheater();
        return;
      }

      if (key === "Escape") {
        if (options.theaterOpen) {
          event.preventDefault();
          options.onExitTheater();
          return;
        }
        const current = api.getState();
        if (current.state.selectedNodeId) {
          event.preventDefault();
          current.clearSelectedNode();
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
      } else if (key === "r" || key === "R") {
        event.preventDefault();
        api.getState().requestRecenter();
      } else if (key === "[") {
        event.preventDefault();
        options.onPrevChapter();
      } else if (key === "]") {
        event.preventDefault();
        options.onNextChapter();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [api]);
}
