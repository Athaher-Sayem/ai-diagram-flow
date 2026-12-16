"use client";

import { CircleAlert, PenLine, RotateCcw, ShieldCheck, Sparkles } from "lucide-react";

type GenerationErrorViewProps = {
  topic: string;
  message: string;
  code?: string;
  retryable?: boolean;
  onRetry: () => void;
  onEdit: () => void;
};

export function GenerationErrorView({
  topic,
  message,
  code,
  retryable = true,
  onRetry,
  onEdit,
}: GenerationErrorViewProps) {
  const configProblem = code === "config" || code === "auth";
  const shownTopic = topic.trim() || "your topic";

  return (
    <section className="generating-shell" aria-labelledby="generation-error-title">
      <div className="panel generating-panel">
        <div className="stage-chrome">
          <span className="stage-chrome-left">
            <span className="stage-dot is-paused" aria-hidden="true" />
            <span className="stage-label">
              Theater stage · <strong>Unavailable</strong>
            </span>
          </span>
          <span className="template-chip">Generation failed</span>
        </div>

        <div className="generating-body" role="alert">
          <div className="generating-inner">
            <div className="state-icon" aria-hidden="true">
              <CircleAlert size={25} />
            </div>
            <p className="eyebrow">We hit a problem</p>
            <h1 id="generation-error-title" className="state-title" style={{ marginTop: 8 }}>
              We couldn&apos;t build this scene
            </h1>
            <p className="state-text">
              “{shownTopic.length > 180 ? `${shownTopic.slice(0, 177)}…` : shownTopic}”
            </p>
            <p className="state-text" style={{ color: "#ffd9dc" }}>
              {message}
            </p>

            <div className="state-actions" style={{ justifyContent: "flex-start" }}>
              <button type="button" className="btn btn-primary" onClick={onRetry}>
                <RotateCcw size={16} aria-hidden="true" />
                {retryable ? "Try again" : "Retry"}
              </button>
              <button type="button" className="btn btn-outline" onClick={onEdit}>
                <PenLine size={16} aria-hidden="true" />
                Edit topic
              </button>
            </div>
          </div>
        </div>
      </div>

      <aside className="panel generating-aside" aria-label="What to do next">
        <p className="eyebrow">What to do next</p>
        <h2 className="section-title" style={{ fontSize: "1.35rem" }}>
          {configProblem ? "The server is missing its AI connection." : "A quick retry usually helps."}
        </h2>
        <div className="generating-aside-points">
          <div className="principle">
            <span className="principle-icon" aria-hidden="true">
              {configProblem ? <ShieldCheck size={15} /> : <RotateCcw size={15} />}
            </span>
            <span>
              {configProblem
                ? "The API key stays on the server. Check that OPENCODE_API_KEY (or OPENCODE_API) is set for the server process, then restart it."
                : "The AI provider can be briefly busy, or its reply failed our checks. Trying again asks for a fresh scene."}
            </span>
          </div>
          <div className="principle">
            <span className="principle-icon" aria-hidden="true">
              <Sparkles size={15} />
            </span>
            <span>
              A mismatch in any arrow, block or code line is caught before playback, so you never see
              a half-broken animation.
            </span>
          </div>
          <div className="principle">
            <span className="principle-icon" aria-hidden="true">
              <PenLine size={15} />
            </span>
            <span>
              If the topic is very broad, try the core path you care about. For example, “How Redis
              cache miss works” instead of “Redis”.
            </span>
          </div>
        </div>
      </aside>
    </section>
  );
}
