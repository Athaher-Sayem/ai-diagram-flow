"use client";

import type { ReactNode } from "react";
import type { CodeBlock, SceneStep, VisualBlock } from "@/lib/scene/schema";
import { VisualBlockView } from "@/components/theater/VisualBlockView";

export type ChapterFigureEntry = {
  step: SceneStep;
  index: number;
};

function CodeFigure({
  code,
  step,
  index,
}: {
  code: CodeBlock;
  step: SceneStep;
  index: number;
}) {
  const lines = code.source.replace(/\n$/, "").split("\n");
  const highlighted = new Set(code.highlight ?? []);
  return (
    <figure className="lesson-figure lesson-code-figure" data-testid="chapter-code-figure">
      <figcaption>
        <span className="figure-step">Step {index + 1}</span>
        <span className="figure-title">{step.title}</span>
        <code className="figure-file">{code.file}</code>
      </figcaption>
      <pre tabIndex={0} aria-label={`${code.file} code from step ${index + 1}`}>
        <code>
          {lines.map((line, lineIndex) => (
            <span
              key={lineIndex}
              className={`code-line ${highlighted.has(lineIndex + 1) ? "is-highlight" : ""}`}
            >
              <span className="code-line-no" aria-hidden="true">
                {lineIndex + 1}
              </span>
              <span className="code-line-text">{line || " "}</span>
            </span>
          ))}
        </code>
      </pre>
    </figure>
  );
}

function VisualFigure({
  visual,
  step,
  index,
}: {
  visual: VisualBlock;
  step: SceneStep;
  index: number;
}) {
  return (
    <figure className="lesson-figure" data-testid="chapter-figure">
      <figcaption>
        <span className="figure-step">Step {index + 1}</span>
        <span className="figure-title">{step.title}</span>
      </figcaption>
      <VisualBlockView block={visual} variant="figure" />
    </figure>
  );
}

/** Renders each chapter step's visual block and code snippet as editorial figures. */
export function ChapterFigures({ entries }: { entries: ChapterFigureEntry[] }) {
  const figures = entries.flatMap(({ step, index }) => {
    const items: Array<{ key: string; node: ReactNode }> = [];
    if (step.visual) {
      items.push({
        key: `${step.id}-visual`,
        node: <VisualFigure key={`${step.id}-visual`} visual={step.visual} step={step} index={index} />,
      });
    }
    if (step.code) {
      items.push({
        key: `${step.id}-code`,
        node: (
          <CodeFigure key={`${step.id}-code`} code={step.code} step={step} index={index} />
        ),
      });
    }
    return items;
  });

  if (figures.length === 0) return null;

  return (
    <div className="chapter-figures" data-testid="chapter-figures">
      {figures.map((item) => item.node)}
    </div>
  );
}
