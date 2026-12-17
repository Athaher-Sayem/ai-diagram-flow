"use client";

import { useEffect, useRef, useState, type RefObject } from "react";

export type SyncBlock = {
  id: string;
  chapterId: string | null;
  stepIndex: number | null;
  top: number;
  bottom: number;
};

/** Picks the block containing the reading line, or the block nearest to it. */
export function chooseActiveBlock(blocks: SyncBlock[], readingLine: number): SyncBlock | null {
  if (blocks.length === 0) return null;
  const sorted = [...blocks].sort((a, b) => a.top - b.top);
  const containing = sorted.find((block) => block.top <= readingLine && block.bottom >= readingLine);
  if (containing) return containing;

  let best: SyncBlock | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const block of sorted) {
    const distance =
      block.top > readingLine ? block.top - readingLine : readingLine - block.bottom;
    if (distance < bestDistance) {
      best = block;
      bestDistance = distance;
    }
  }
  return best;
}

export type ReadAlongActiveInfo = {
  blockId: string;
  chapterId: string | null;
  stepIndex: number | null;
};

/**
 * Scroll-spy for the lesson reader: watches blocks marked with
 * `data-readalong-block` and reports the block crossing the reading line.
 */
export function useReadAlongSync({
  enabled,
  readerRef,
  initialChapterId = null,
  onActive,
}: {
  enabled: boolean;
  readerRef: RefObject<HTMLElement | null>;
  initialChapterId?: string | null;
  onActive: (info: ReadAlongActiveInfo) => void;
}): { activeChapterId: string | null } {
  const [activeChapterId, setActiveChapterId] = useState<string | null>(initialChapterId);
  const onActiveRef = useRef(onActive);
  const lastKeyRef = useRef<string | null>(null);

  useEffect(() => {
    onActiveRef.current = onActive;
  }, [onActive]);

  useEffect(() => {
    if (!enabled) return;
    let frame: number | null = null;

    const measure = () => {
      frame = null;
      const root = readerRef.current;
      if (!root) return;
      const elements = Array.from(
        root.querySelectorAll<HTMLElement>("[data-readalong-block]"),
      );
      if (elements.length === 0) return;

      const blocks: SyncBlock[] = elements.map((element, arrayIndex) => {
        const stepAttr = element.dataset.stepIndex;
        const parsedStep =
          stepAttr !== undefined && stepAttr !== "" ? Number(stepAttr) : null;
        return {
          id: element.id || `block-${arrayIndex}`,
          chapterId: element.dataset.chapterId || null,
          stepIndex: parsedStep !== null && Number.isFinite(parsedStep) ? parsedStep : null,
          top: element.getBoundingClientRect().top,
          bottom: element.getBoundingClientRect().bottom,
        };
      });

      const readingLine = window.innerHeight * 0.38;
      const chosen = chooseActiveBlock(blocks, readingLine);
      if (!chosen) return;

      if (chosen.chapterId !== null) {
        setActiveChapterId((previous) => (previous === chosen.chapterId ? previous : chosen.chapterId));
      }
      const key = `${chosen.id}|${chosen.chapterId ?? ""}|${chosen.stepIndex ?? ""}`;
      if (lastKeyRef.current === key) return;
      lastKeyRef.current = key;
      onActiveRef.current({
        blockId: chosen.id,
        chapterId: chosen.chapterId,
        stepIndex: chosen.stepIndex,
      });
    };

    const schedule = () => {
      if (frame !== null) return;
      frame = window.requestAnimationFrame(measure);
    };

    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [enabled, readerRef]);

  return { activeChapterId };
}
