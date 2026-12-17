"use client";

import { CircleAlert, LoaderCircle, RotateCcw } from "lucide-react";
import type { GenerationStage } from "@/lib/client/generation-stages";
import type { LessonPlan } from "@/lib/lessons/plan";

export type StagePlaceholderProps = {
  variant: "loading" | "error" | "diagram-failed";
  plan?: LessonPlan | null;
  stages?: GenerationStage[];
  message?: string | null;
  onRetry?: () => void;
  retryLabel?: string;
  onCancel?: () => void;
};

/** Blueprint frame shown while the scene is planned/drawn or when it failed. */
export function StagePlaceholder({
  variant,
  plan,
  stages = [],
  message,
  onRetry,
  retryLabel,
  onCancel,
}: StagePlaceholderProps) {
  const failed = variant !== "loading";
  const title =
    variant === "diagram-failed"
      ? "The diagram could not be drawn"
      : variant === "error"
        ? "The stage is not ready yet"
        : plan
          ? "Drawing the scene from your outline"
          : "Planning chapters and key ideas";

  const plannedSteps = plan
    ? plan.chapters.reduce((total, chapter) => total + chapter.steps.length, 0)
    : 0;

  return (
    <div
      className={`stage-placeholder ${failed ? "is-failed" : "is-loading"}`}
      role={failed ? "alert" : "status"}
      aria-live={failed ? "assertive" : "polite"}
      data-testid="stage-placeholder"
    >
      <div className="placeholder-grid" aria-hidden="true">
        <span />
        <span />
        <span />
        <span />
      </div>
      <div className="placeholder-content">
        <p className="eyebrow">
          {variant === "diagram-failed"
            ? "Diagram unavailable"
            : variant === "error"
              ? "Stage unavailable"
              : "Preparing the blueprint"}
        </p>
        <h2 className="placeholder-title">{title}</h2>

        {message ? <p className="placeholder-message">{message}</p> : null}

        {variant === "loading" ? (
          <>
            <p className="placeholder-note">
              <LoaderCircle size={15} className="spinner" aria-hidden="true" />
              {plan
                ? `Outline ready: ${plan.chapters.length} chapters · ${plannedSteps} planned steps · ${plan.template}`
                : "The planner is choosing chapters, checkpoints and a step skeleton."}
            </p>
            {stages.length > 0 ? (
              <ol className="placeholder-stages">
                {stages.map((stage) => (
                  <li key={stage.id} className={`is-${stage.status}`}>
                    <span className="stage-marker" aria-hidden="true">
                      {stage.status === "done" ? "✓" : stage.status === "current" ? "•" : "○"}
                    </span>
                    <span>
                      <strong>{stage.label}</strong>
                      {stage.note ? <em>{stage.note}</em> : null}
                    </span>
                  </li>
                ))}
              </ol>
            ) : null}
          </>
        ) : (
          <p className="placeholder-note">
            <CircleAlert size={15} aria-hidden="true" />
            The written answer still streams below. Retry the diagram, or start over with a new
            topic.
          </p>
        )}

        <div className="placeholder-actions">
          {failed && onRetry ? (
            <button type="button" className="btn btn-primary" onClick={onRetry}>
              <RotateCcw size={15} aria-hidden="true" />
              {retryLabel ?? (variant === "diagram-failed" ? "Retry diagram" : "Try again")}
            </button>
          ) : null}
          {onCancel ? (
            <button type="button" className="btn btn-outline" onClick={onCancel}>
              Cancel
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
