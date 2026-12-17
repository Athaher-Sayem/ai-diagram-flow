"use client";

import type { ChapterView } from "@/lib/lessons/view";

/** Chapter navigation rail (sticky on desktop, a scrollable chip row on mobile). */
export function ChapterRail({
  chapters,
  activeChapterId,
  onSelectChapter,
}: {
  chapters: ChapterView[];
  activeChapterId: string | null;
  onSelectChapter: (chapterId: string) => void;
}) {
  if (chapters.length === 0) return null;

  return (
    <nav className="chapter-rail" aria-label="Chapters" data-testid="chapter-rail">
      <p className="eyebrow rail-title">Chapters</p>
      <ol className="rail-list">
        {chapters.map((chapter) => {
          const active = chapter.id === activeChapterId;
          return (
            <li key={chapter.id}>
              <a
                href={`#chapter-${chapter.id}`}
                className={`rail-link ${active ? "is-active" : ""}`}
                aria-current={active ? "location" : undefined}
                onClick={(event) => {
                  event.preventDefault();
                  onSelectChapter(chapter.id);
                }}
              >
                <span className="rail-num" aria-hidden="true">
                  {String(chapter.index).padStart(2, "0")}
                </span>
                <span className="rail-label">
                  {chapter.heading}
                  {chapter.addedByTurn ? <span className="rail-new">New</span> : null}
                </span>
              </a>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
