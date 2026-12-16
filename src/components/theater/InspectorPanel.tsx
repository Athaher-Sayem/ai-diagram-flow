"use client";

import { Code2, FileCode2, Lightbulb } from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import type { SceneStep } from "@/lib/scene/schema";

type InspectorPanelProps = {
  step: SceneStep | null;
  stepNumber: number;
  settled: boolean;
};

export function InspectorPanel({ step, stepNumber, settled }: InspectorPanelProps) {
  const [tab, setTab] = useState<"why" | "code">("why");
  const baseId = useId();
  const whyTabRef = useRef<HTMLButtonElement>(null);
  const codeTabRef = useRef<HTMLButtonElement>(null);

  const whyTabId = `${baseId}-why-tab`;
  const codeTabId = `${baseId}-code-tab`;
  const whyPaneId = `${baseId}-why-pane`;
  const codePaneId = `${baseId}-code-pane`;

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const next = tab === "why" ? "code" : "why";
    setTab(next);
    (next === "why" ? whyTabRef : codeTabRef).current?.focus();
  }

  const code = step?.code;
  const codeLines = code ? code.source.split(/\r?\n/) : [];
  const highlighted = new Set(code?.highlight ?? []);

  return (
    <aside className="panel inspector-panel" aria-label="Why this step and code">
      <div className="inspector-tabs" role="tablist" aria-label="Step detail">
        <button
          ref={whyTabRef}
          type="button"
          id={whyTabId}
          role="tab"
          aria-selected={tab === "why"}
          aria-controls={whyPaneId}
          tabIndex={tab === "why" ? 0 : -1}
          className="inspector-tab"
          onClick={() => setTab("why")}
          onKeyDown={handleTabKeyDown}
        >
          Why this step
        </button>
        <button
          ref={codeTabRef}
          type="button"
          id={codeTabId}
          role="tab"
          aria-selected={tab === "code"}
          aria-controls={codePaneId}
          tabIndex={tab === "code" ? 0 : -1}
          className="inspector-tab"
          onClick={() => setTab("code")}
          onKeyDown={handleTabKeyDown}
        >
          Code
        </button>
      </div>

      <div className="inspector-scroll">
        <section
          id={whyPaneId}
          role="tabpanel"
          aria-labelledby={whyTabId}
          className="inspector-block inspector-pane"
          data-mobile-hidden={tab !== "why"}
        >
          <div className="inspector-heading">
            <h2 className="inspector-title">Why this step</h2>
            <span className="template-chip" style={{ color: "var(--request)" }}>
              {step ? `Step ${stepNumber}` : "Intro"}
            </span>
          </div>

          {step ? (
            <>
              <p className="inspector-narration" style={{ marginTop: 0 }}>
                {step.narration}
              </p>
              <div
                className="panel-soft"
                style={{ marginTop: 14, padding: "13px 14px", borderLeft: "2px solid var(--request)" }}
              >
                <p className="eyebrow" style={{ display: "flex", alignItems: "center", gap: 7 }}>
                  <Lightbulb size={13} aria-hidden="true" />
                  The reason
                </p>
                <p className="why-step">{step.why}</p>
              </div>
            </>
          ) : (
            <p className="inspector-narration" style={{ marginTop: 0 }}>
              Each step shows one idea and explains why it matters. The title shot is playing now —
              the first block enters in a moment.
            </p>
          )}
        </section>

        <section
          id={codePaneId}
          role="tabpanel"
          aria-labelledby={codeTabId}
          className="inspector-block inspector-pane"
          data-mobile-hidden={tab !== "code"}
        >
          <div className="inspector-heading">
            <h2 className="inspector-title">Code behind this step</h2>
            <Code2 size={15} aria-hidden="true" style={{ color: "var(--muted)" }} />
          </div>

          {code ? (
            <>
              <div className="code-card">
                <div className="code-card-head">
                  <span className="code-card-file">
                    <FileCode2 size={13} aria-hidden="true" />
                    {code.file}
                  </span>
                  <span>{code.language}</span>
                </div>
                <pre className="code-lines" tabIndex={0} aria-label={`Code in ${code.file}`}>
                  <code>
                    {codeLines.map((line, index) => {
                      const lineNo = index + 1;
                      const isHighlighted = settled && highlighted.has(lineNo);
                      return (
                        <span
                          key={lineNo}
                          className={`code-line ${isHighlighted ? "is-highlighted" : ""}`}
                        >
                          <span className="code-line-no">{lineNo}</span>
                          <span>{line || " "}</span>
                        </span>
                      );
                    })}
                  </code>
                </pre>
              </div>
              <p className="inspector-text" style={{ marginTop: 12, fontSize: 13 }}>
                {settled
                  ? highlighted.size > 0
                    ? "The highlighted lines are the ones causing what is on the stage."
                    : "This step's code has no highlighted lines."
                  : "Line highlights appear once this step's animations finish."}
              </p>
            </>
          ) : (
            <p className="code-empty">
              {step
                ? "No code needed for this step — the idea is shown on the stage."
                : "No code yet. The scene is about to start."}
            </p>
          )}
        </section>
      </div>
    </aside>
  );
}
