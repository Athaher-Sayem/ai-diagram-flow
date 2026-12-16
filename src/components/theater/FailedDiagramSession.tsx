"use client";

import { CircleAlert, Code2, Lightbulb, Plus, RotateCcw } from "lucide-react";
import { WrittenAnswerPanel, type AnswerViewState } from "@/components/answer/WrittenAnswerPanel";
import type { LessonTurn } from "@/lib/lessons/types";

type FailedDiagramSessionProps = {
  lesson: {
    id: string;
    topic: string;
    turns: LessonTurn[];
    saved?: boolean;
    isExample?: boolean;
  };
  answer: AnswerViewState;
  onNewTopic: () => void;
  onRetryDiagram: () => void;
};

/**
 * Shown when the diagram failed validation but the written answer is still
 * streaming. The stage explains the failure with a retry button; the complete
 * answer appears below like a normal lesson.
 */
export function FailedDiagramSession({
  lesson,
  answer,
  onNewTopic,
  onRetryDiagram,
}: FailedDiagramSessionProps) {
  return (
    <div data-testid="failed-diagram-session">
      <div className="workspace-top">
        <div className="workspace-bar">
          <div className="workspace-topic">
            <p className="workspace-topic-title" title={lesson.topic}>
              {lesson.topic}
            </p>
            <p className="workspace-topic-meta">Diagram unavailable · Written answer below</p>
          </div>
          <div className="workspace-actions">
            <button type="button" className="btn btn-outline" onClick={onNewTopic}>
              <Plus size={16} aria-hidden="true" />
              New topic
            </button>
          </div>
        </div>
      </div>

      <div className="theater-layout">
        <section className="panel stage-panel" aria-label="Theater stage">
          <div className="stage-chrome">
            <span className="stage-chrome-left">
              <span className="stage-dot is-paused" aria-hidden="true" />
              <span className="stage-label">
                Theater stage · <strong>Unavailable</strong>
              </span>
            </span>
            <span className="template-chip">Diagram failed</span>
          </div>
          <div className="stage-surface">
            <div className="stage-content">
              <div className="state-panel" role="alert">
                <div className="state-inner">
                  <div className="state-icon" aria-hidden="true">
                    <CircleAlert size={25} />
                  </div>
                  <h2 className="state-title">The diagram could not be built</h2>
                  <p className="state-text">
                    The scene did not pass its checks after three attempts, so a broken animation
                    is never shown. Your complete written answer is still being written below.
                  </p>
                  <div className="state-actions">
                    <button type="button" className="btn btn-primary" onClick={onRetryDiagram}>
                      <RotateCcw size={16} aria-hidden="true" />
                      Retry diagram
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <aside className="panel inspector-panel" aria-label="Why this step and code">
          <div className="inspector-scroll">
            <section className="inspector-block">
              <div className="inspector-heading">
                <h2 className="inspector-title">Why this step</h2>
                <span className="template-chip">Unavailable</span>
              </div>
              <p className="inspector-narration" style={{ marginTop: 0 }}>
                There are no steps to show because the scene failed validation. The failure was
                caught before playback, and no partial or broken diagram was displayed.
              </p>
              <div
                className="panel-soft"
                style={{ marginTop: 14, padding: "13px 14px", borderLeft: "2px solid var(--error)" }}
              >
                <p className="eyebrow" style={{ display: "flex", alignItems: "center", gap: 7 }}>
                  <Lightbulb size={13} aria-hidden="true" />
                  What still works
                </p>
                <p className="why-step">
                  The written answer streams normally and does not depend on the diagram. Use Retry
                  diagram to ask for a fresh scene.
                </p>
              </div>
            </section>
            <section className="inspector-block">
              <div className="inspector-heading">
                <h2 className="inspector-title">Code behind this step</h2>
                <Code2 size={15} aria-hidden="true" style={{ color: "var(--muted)" }} />
              </div>
              <p className="code-empty">
                Code snippets belong to diagram steps, so they appear here once a diagram passes
                its checks.
              </p>
            </section>
          </div>
        </aside>

        <section className="panel transport-panel" aria-label="Playback unavailable">
          <div className="step-kicker">
            <strong>Diagram unavailable</strong>
            <span aria-hidden="true">·</span>
            <span>written answer below</span>
          </div>
          <h2 className="step-title">The explanation is still ready</h2>
          <p className="step-narration">
            Playback controls need a valid scene. You can read the complete answer, retry the
            diagram, or start a new topic.
          </p>
        </section>
      </div>

      <WrittenAnswerPanel
        lesson={{
          id: lesson.id,
          topic: lesson.topic,
          turns: lesson.turns,
          isExample: lesson.isExample ?? false,
          saved: lesson.saved ?? false,
        }}
        scene={null}
        activeStepId={null}
        answer={answer}
        allowFollowUps={false}
      />
    </div>
  );
}
