"use client";

import { Check, Circle, LoaderCircle, Orbit, ShieldCheck, Sparkles } from "lucide-react";

export type GenerationStageStatus = "pending" | "current" | "done" | "error";

export type GenerationStage = {
  id: string;
  label: string;
  note?: string;
  status: GenerationStageStatus;
};

type GeneratingViewProps = {
  topic: string;
  stages: GenerationStage[];
  headline?: string;
  onCancel?: () => void;
};

export const DEFAULT_GENERATION_STAGES: GenerationStage[] = [
  { id: "planning", label: "Planning the explanation", status: "pending" },
  { id: "building", label: "Building the scene", status: "pending" },
  { id: "checking", label: "Checking it", status: "pending" },
  { id: "laying-out", label: "Setting the stage", status: "pending" },
];

function ProgressIcon({ status }: { status: GenerationStageStatus }) {
  if (status === "done") return <Check size={13} aria-hidden="true" />;
  if (status === "current") {
    return <LoaderCircle size={13} className="spinner" aria-hidden="true" />;
  }
  if (status === "error") return <span aria-hidden="true">!</span>;
  return <Circle size={9} aria-hidden="true" />;
}

export function GeneratingView({
  topic,
  stages,
  headline = "Building your scene",
  onCancel,
}: GeneratingViewProps) {
  const shownTopic = topic.trim() || "your topic";

  return (
    <section className="generating-shell" aria-labelledby="generating-title">
      <div className="panel generating-panel">
        <div className="stage-chrome">
          <span className="stage-chrome-left">
            <span className="stage-dot is-paused" aria-hidden="true" />
            <span className="stage-label">
              Theater stage · <strong>Preparing</strong>
            </span>
          </span>
          <span className="template-chip">Live progress</span>
        </div>

        <div className="generating-body" role="status" aria-live="polite">
          <div className="generating-inner">
            <div className="generating-orbit" aria-hidden="true">
              <Orbit size={30} />
            </div>
            <p className="eyebrow">Generating lesson</p>
            <h1
              id="generating-title"
              className="state-title"
              style={{ marginTop: 8, textAlign: "left" }}
            >
              {headline}
            </h1>
            <p className="state-text" style={{ textAlign: "left" }}>
              “{shownTopic.length > 180 ? `${shownTopic.slice(0, 177)}…` : shownTopic}”
            </p>

            <ol className="progress-list" aria-label="Generation progress">
              {stages.map((stage) => (
                <li
                  key={stage.id}
                  className={`progress-item is-${stage.status}`}
                  aria-current={stage.status === "current" ? "step" : undefined}
                >
                  <span className="progress-icon">
                    <ProgressIcon status={stage.status} />
                  </span>
                  <span>{stage.label}</span>
                  {stage.note ? <span className="progress-note">{stage.note}</span> : null}
                </li>
              ))}
            </ol>

            {onCancel ? (
              <div style={{ marginTop: 22 }}>
                <button type="button" className="btn btn-ghost" onClick={onCancel}>
                  Cancel
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <aside className="panel generating-aside" aria-label="What happens while the scene is built">
        <p className="eyebrow">While you wait</p>
        <h2 className="section-title" style={{ fontSize: "1.35rem" }}>
          A checked script, then our own stage.
        </h2>
        <div className="generating-aside-points">
          <div className="principle">
            <span className="principle-icon" aria-hidden="true">
              <Sparkles size={15} />
            </span>
            <span>
              <strong>Structure first.</strong> The model returns a JSON scene script with nodes,
              edges, steps and short “why” notes.
            </span>
          </div>
          <div className="principle">
            <span className="principle-icon" aria-hidden="true">
              <ShieldCheck size={15} />
            </span>
            <span>
              <strong>Checked before it plays.</strong> We verify every arrow, active block and code
              line reference. If something breaks, the script is repaired.
            </span>
          </div>
        </div>

        <div className="skeleton-stage" aria-hidden="true">
          <div className="skeleton-line" style={{ width: "42%" }} />
          <div className="skeleton-row">
            <div className="skeleton-node" />
            <div className="skeleton-node" />
            <div className="skeleton-node" />
          </div>
          <div className="skeleton-line" style={{ width: "66%" }} />
          <div className="skeleton-line" style={{ width: "48%" }} />
        </div>

        <p className="text-secondary" style={{ marginTop: "auto", paddingTop: 18, fontSize: 12.5 }}>
          The stage starts playing as soon as the scene passes validation.
        </p>
      </aside>
    </section>
  );
}
