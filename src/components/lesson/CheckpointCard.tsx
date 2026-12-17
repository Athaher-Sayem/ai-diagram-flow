"use client";

import { Eye, EyeOff } from "lucide-react";
import { useId, useState } from "react";
import type { LessonCheckpoint } from "@/lib/lessons/plan";

/** A self-check recall card at the end of a chapter (no scoring, local reveal). */
export function CheckpointCard({
  checkpoint,
  chapterNumber,
}: {
  checkpoint: LessonCheckpoint | null;
  chapterNumber: number;
}) {
  const [revealed, setRevealed] = useState(false);
  const answerId = useId();

  if (!checkpoint) return null;

  return (
    <aside
      className={`checkpoint-card ${revealed ? "is-revealed" : ""}`}
      aria-label={`Self-check for chapter ${chapterNumber}`}
      data-testid="checkpoint-card"
    >
      <p className="eyebrow">Self-check · Chapter {chapterNumber}</p>
      <p className="checkpoint-question">{checkpoint.question}</p>
      <button
        type="button"
        className="btn btn-outline btn-sm checkpoint-toggle"
        aria-expanded={revealed}
        aria-controls={answerId}
        onClick={() => setRevealed((value) => !value)}
      >
        {revealed ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
        {revealed ? "Hide answer" : "Reveal answer"}
      </button>
      <div id={answerId} className="checkpoint-answer" hidden={!revealed}>
        <p>{checkpoint.answer}</p>
      </div>
    </aside>
  );
}
