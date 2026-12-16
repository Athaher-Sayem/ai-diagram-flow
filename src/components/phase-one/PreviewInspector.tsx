"use client";

import { Code2, FileCode2, Lightbulb } from "lucide-react";
import { useId, useState } from "react";

type PreviewInspectorProps = {
  highlightCode?: boolean;
};

const SAMPLE_LINES = [
  "const cached = await redis.get(key);",
  "if (cached) return res.json(JSON.parse(cached));",
  "next();",
];
const SAMPLE_HIGHLIGHT = new Set([1, 3]);

export function PreviewInspector({ highlightCode = true }: PreviewInspectorProps) {
  const [tab, setTab] = useState<"why" | "code">("why");
  const baseId = useId();
  const whyTabId = `${baseId}-why-tab`;
  const codeTabId = `${baseId}-code-tab`;
  const whyPaneId = `${baseId}-why-pane`;
  const codePaneId = `${baseId}-code-pane`;

  return (
    <aside className="panel inspector-panel" aria-label="Why this step and code">
      <div className="inspector-tabs" role="tablist" aria-label="Step detail">
        <button
          type="button"
          id={whyTabId}
          role="tab"
          aria-selected={tab === "why"}
          aria-controls={whyPaneId}
          className="inspector-tab"
          onClick={() => setTab("why")}
          tabIndex={tab === "why" ? 0 : -1}
        >
          Why this step
        </button>
        <button
          type="button"
          id={codeTabId}
          role="tab"
          aria-selected={tab === "code"}
          aria-controls={codePaneId}
          className="inspector-tab"
          onClick={() => setTab("code")}
          tabIndex={tab === "code" ? 0 : -1}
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
              Step 7
            </span>
          </div>

          <p className="inspector-narration" style={{ marginTop: 0 }}>
            Redis has no value for this key, so it returns <code>nil</code>.
          </p>

          <div
            className="panel-soft"
            style={{ marginTop: 14, padding: "13px 14px", borderLeft: "2px solid var(--request)" }}
          >
            <p className="eyebrow" style={{ display: "flex", alignItems: "center", gap: 7 }}>
              <Lightbulb size={13} aria-hidden="true" />
              The reason
            </p>
            <p className="why-step">
              The app must know the data is not cached before asking the database. Otherwise it
              would return nothing to the user.
            </p>
          </div>

          <p className="inspector-text" style={{ marginTop: 14, fontSize: 13 }}>
            <strong style={{ color: "var(--ink)", fontWeight: 500 }}>New term:</strong>{" "}
            <code>nil</code> means “nothing found for this key.”
          </p>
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

          <div className="code-card">
            <div className="code-card-head">
              <span className="code-card-file">
                <FileCode2 size={13} aria-hidden="true" />
                cache.js
              </span>
              <span>JavaScript</span>
            </div>
            <pre className="code-lines" tabIndex={0} aria-label="Code in cache.js">
              <code>
                {SAMPLE_LINES.map((line, index) => {
                  const lineNo = index + 1;
                  const highlighted = highlightCode && SAMPLE_HIGHLIGHT.has(lineNo);
                  return (
                    <span
                      key={lineNo}
                      className={`code-line ${highlighted ? "is-highlighted" : ""}`}
                    >
                      <span className="code-line-no">{lineNo}</span>
                      <span>{line}</span>
                    </span>
                  );
                })}
              </code>
            </pre>
          </div>

          <p className="inspector-text" style={{ marginTop: 12, fontSize: 13 }}>
            {highlightCode
              ? "The highlighted lines run right now: the cache lookup returns nothing, so the request moves on."
              : "Line highlights appear once the step finishes."}
          </p>
        </section>
      </div>
    </aside>
  );
}
