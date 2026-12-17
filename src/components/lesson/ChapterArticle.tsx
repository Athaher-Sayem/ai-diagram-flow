"use client";

import { LoaderCircle } from "lucide-react";
import { MarkdownBody } from "@/components/answer/MarkdownBody";
import type { LessonViewModel } from "@/lib/lessons/view";
import type { Scene } from "@/lib/scene/schema";
import type { ChapterView } from "@/lib/lessons/view";
import { ChapterFigures, type ChapterFigureEntry } from "./ChapterFigures";
import { CheckpointCard } from "./CheckpointCard";

export function ChapterArticle({
  chapter,
  scene,
  streamingTurnIndex,
  pendingInitial = false,
  embeddedInFollowUp = false,
}: {
  chapter: ChapterView;
  scene: Scene | null;
  streamingTurnIndex: number | null;
  pendingInitial?: boolean;
  embeddedInFollowUp?: boolean;
}) {
  const body = chapter.section?.body?.trim() ?? "";
  const isStreamingChapter =
    streamingTurnIndex !== null && chapter.turnIndex === streamingTurnIndex;
  const showSkeleton = body.length === 0 && (isStreamingChapter || pendingInitial);

  const entries: ChapterFigureEntry[] = [];
  if (scene) {
    for (const stepId of chapter.stepIds) {
      const index = scene.steps.findIndex((step) => step.id === stepId);
      if (index !== -1) entries.push({ step: scene.steps[index], index });
    }
  }

  return (
    <article
      id={`chapter-${chapter.id}`}
      className={`chapter-article ${embeddedInFollowUp ? "is-followup-chapter" : ""}`}
      data-testid="chapter-article"
      data-readalong-block
      data-chapter-id={chapter.id}
      data-step-index={chapter.anchorStepIndex ?? undefined}
      data-step-ids={chapter.stepIds.join(" ")}
    >
      <header className="chapter-head">
        <span className="chapter-numeral" aria-hidden="true">
          {String(chapter.index).padStart(2, "0")}
        </span>
        <div className="chapter-head-copy">
          <p className="eyebrow">
            Chapter {chapter.index}
            {chapter.addedByTurn ? " · New" : ""}
          </p>
          <h2 className="chapter-title">{chapter.heading}</h2>
        </div>
      </header>

      {chapter.takeaway ? <p className="chapter-takeaway">{chapter.takeaway}</p> : null}

      <div className="chapter-prose">
        {body ? (
          <MarkdownBody>{body}</MarkdownBody>
        ) : showSkeleton ? (
          <div className="chapter-streaming" role="status" aria-live="polite">
            <LoaderCircle size={16} className="spinner" aria-hidden="true" />
            <span>Writing this chapter…</span>
          </div>
        ) : null}
      </div>

      <ChapterFigures entries={entries} />
      <CheckpointCard checkpoint={chapter.checkpoint} chapterNumber={chapter.index} />
    </article>
  );
}

export type ChapterLookup = LessonViewModel["chapterForId"];
