"use client";

import {
  ArrowUp,
  BookOpen,
  CircleAlert,
  CornerDownRight,
  LoaderCircle,
  RotateCcw,
} from "lucide-react";
import { useMemo, useState, type FormEvent, type MouseEvent } from "react";
import { stepIndexForSection } from "@/lib/answers/plan";
import type { ClientLesson, AnswerSection, LessonTurn } from "@/lib/lessons/types";
import type { Scene } from "@/lib/scene/schema";
import { MarkdownBody } from "./MarkdownBody";

export type AnswerViewState = {
  initialStreaming: boolean;
  initialError: string | null;
  followUpPending: boolean;
  followUpError: string | null;
  followUpProgress: string | null;
  lastFollowUpQuestion: string | null;
  streamingTurnIndex: number | null;
  onFollowUp: (question: string) => void;
  onRetryInitialAnswer: () => void;
  onRetryFollowUp: () => void;
};

type WrittenAnswerPanelProps = {
  lesson: Pick<ClientLesson, "id" | "topic" | "turns" | "isExample" | "saved">;
  scene: Scene | null;
  activeStepId: string | null;
  answer: AnswerViewState;
  onJumpToStep?: (stepIndex: number) => void;
  allowFollowUps?: boolean;
};

export function sectionAnchorId(turnIndex: number, sectionId: string): string {
  return `answer-${turnIndex}-${sectionId}`;
}

function StreamingPlaceholder({ text }: { text: string }) {
  return (
    <div className="answer-stream-placeholder" role="status" aria-live="polite">
      <div className="answer-stream-row">
        <LoaderCircle size={17} className="spinner" aria-hidden="true" />
        <span>{text}</span>
      </div>
      <div className="answer-skeleton" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}

function visibleSections(turn: LessonTurn): AnswerSection[] {
  return turn.sections.filter((section) => section.body.trim().length > 0);
}

function latestFollowUps(turns: LessonTurn[]): string[] {
  for (let index = turns.length - 1; index >= 0; index -= 1) {
    if (turns[index].followUps.length > 0) return turns[index].followUps;
  }
  return [];
}

export function WrittenAnswerPanel({
  lesson,
  scene,
  activeStepId,
  answer,
  onJumpToStep,
  allowFollowUps = true,
}: WrittenAnswerPanelProps) {
  const [followUpText, setFollowUpText] = useState("");
  const [inputError, setInputError] = useState<string | null>(null);

  const initialTurnIndex = useMemo(() => {
    const index = lesson.turns.findIndex((turn) => turn.question === null);
    return index === -1 ? 0 : index;
  }, [lesson.turns]);
  const initialTurn = lesson.turns[initialTurnIndex];

  const tocSections = useMemo(
    () => (initialTurn ? visibleSections(initialTurn) : []),
    [initialTurn],
  );

  function sectionIsActive(section: Pick<AnswerSection, "id" | "stepIds">): boolean {
    if (!scene || !activeStepId) return false;
    if (section.stepIds.includes(activeStepId)) return true;
    const activeStep = scene.steps.find((step) => step.id === activeStepId);
    return Boolean(activeStep?.answerSection && activeStep.answerSection === section.id);
  }

  function stepIndexFor(section: Pick<AnswerSection, "id" | "stepIds">): number | null {
    if (!scene) return null;
    return stepIndexForSection(section, scene);
  }

  function jumpToSectionStep(section: Pick<AnswerSection, "id" | "stepIds">) {
    const index = stepIndexFor(section);
    if (index !== null) onJumpToStep?.(index);
  }

  function handleTocClick(event: MouseEvent<HTMLAnchorElement>, section: AnswerSection) {
    event.preventDefault();
    const anchor = document.getElementById(sectionAnchorId(initialTurnIndex, section.id));
    anchor?.scrollIntoView({ behavior: "smooth", block: "center" });
    jumpToSectionStep(section);
  }

  function handleFollowUpSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const question = followUpText.trim();
    if (question.length < 3) {
      setInputError("Ask a question with at least 3 characters.");
      return;
    }
    if (question.length > 500) {
      setInputError("Keep follow-up questions under 500 characters.");
      return;
    }
    setInputError(null);
    setFollowUpText("");
    answer.onFollowUp(question);
  }

  const showToc = Boolean(scene) && tocSections.length > 1;
  const followUps = latestFollowUps(lesson.turns);
  const hasAnswerContent = lesson.turns.some((turn) => visibleSections(turn).length > 0);
  const canFollowUp =
    allowFollowUps &&
    Boolean(scene) &&
    !answer.initialStreaming &&
    !answer.followUpPending &&
    (lesson.isExample || lesson.saved !== false) &&
    hasAnswerContent;
  const followUpHint = !allowFollowUps
    ? null
    : answer.initialStreaming
      ? "You can ask a follow-up once the written answer finishes."
      : lesson.saved === false && !lesson.isExample
        ? "Follow-ups become available once this lesson is saved. If the answer failed, generate it again."
        : null;

  return (
    <section id="written-answer" className="answer-section" aria-labelledby="answer-title">
      <div className="panel answer-panel">
        <div className="answer-head">
          <div className="answer-head-title">
            <span className="answer-icon" aria-hidden="true">
              <BookOpen size={17} />
            </span>
            <div>
              <p className="eyebrow">Written answer</p>
              <h2
                id="answer-title"
                style={{ marginTop: 3, fontSize: 18, letterSpacing: "-0.02em" }}
              >
                {lesson.topic}
              </h2>
            </div>
          </div>
          <span className="template-chip">
            {scene
              ? `${scene.template} · ${scene.steps.length}-step scene`
              : "Written answer only"}
          </span>
        </div>

        {answer.initialError ? (
          <div className="answer-banner is-error" role="alert">
            <CircleAlert size={17} aria-hidden="true" />
            <span>{answer.initialError}</span>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={answer.onRetryInitialAnswer}
            >
              Generate again
            </button>
          </div>
        ) : null}

        <div className={`answer-body ${showToc ? "" : "no-toc"}`}>
          {showToc ? (
            <aside className="answer-aside" aria-label="In this answer">
              <div className="answer-aside-sticky">
                <p className="eyebrow">In this answer</p>
                <nav aria-label="Answer sections">
                  <ul className="answer-toc">
                    {tocSections.map((section) => {
                      const active = sectionIsActive(section);
                      return (
                        <li key={section.id}>
                          <a
                            href={`#${sectionAnchorId(initialTurnIndex, section.id)}`}
                            className={active ? "is-active" : ""}
                            aria-current={active ? "true" : undefined}
                            onClick={(event) => handleTocClick(event, section)}
                          >
                            {section.heading}
                          </a>
                        </li>
                      );
                    })}
                  </ul>
                </nav>
              </div>
            </aside>
          ) : null}

          <article className="answer-main">
            {lesson.turns.length === 0 && answer.initialStreaming ? (
              <StreamingPlaceholder text="Writing the complete answer…" />
            ) : null}

            {lesson.turns.map((turn, turnIndex) => {
              const sections = visibleSections(turn);
              const isStreamingTurn = answer.streamingTurnIndex === turnIndex;
              const isInitial = turn.question === null;

              return (
                <section
                  key={turn.id}
                  className={`answer-turn ${isInitial ? "answer-turn-initial" : "answer-turn-followup"}`}
                  aria-label={turn.question ? `Follow-up: ${turn.question}` : "Initial answer"}
                >
                  {!isInitial ? (
                    <div className="answer-followup-banner">
                      <p className="eyebrow">Follow-up</p>
                      <p className="answer-followup-question">{turn.question}</p>
                    </div>
                  ) : null}

                  {sections.length === 0 && isStreamingTurn ? (
                    <StreamingPlaceholder
                      text={isInitial ? "Writing the complete answer…" : "Writing the follow-up answer…"}
                    />
                  ) : null}

                  {sections.map((section) => {
                    const active = sectionIsActive(section);
                    const stepIndex = stepIndexFor(section);
                    const anchorId = sectionAnchorId(turnIndex, section.id);
                    const canJump = stepIndex !== null && Boolean(onJumpToStep);

                    return (
                      <div
                        key={`${turn.id}-${section.id}`}
                        className={`answer-block ${active ? "is-active" : ""}`}
                        data-section-id={section.id}
                      >
                        <h3 id={anchorId} className="answer-h2 answer-section-heading">
                          {canJump ? (
                            <button
                              type="button"
                              className="answer-heading-button"
                              onClick={() => jumpToSectionStep(section)}
                              title={`Jump the stage to step ${(stepIndex ?? 0) + 1}`}
                            >
                              <span>{section.heading}</span>
                              <span
                                className={`answer-heading-jump ${active ? "is-active" : ""}`}
                              >
                                {active ? "On stage now" : `Step ${(stepIndex ?? 0) + 1}`}
                              </span>
                            </button>
                          ) : (
                            <span className="answer-heading-plain">{section.heading}</span>
                          )}
                        </h3>

                        <MarkdownBody>{section.body}</MarkdownBody>

                        {isStreamingTurn && section === sections[sections.length - 1] ? (
                          <span className="answer-stream-caret" aria-hidden="true" />
                        ) : null}
                      </div>
                    );
                  })}
                </section>
              );
            })}

            {answer.followUpError ? (
              <div className="answer-banner is-error answer-followup-error" role="alert">
                <CircleAlert size={17} aria-hidden="true" />
                <span>{answer.followUpError}</span>
                {answer.lastFollowUpQuestion ? (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={answer.onRetryFollowUp}
                  >
                    <RotateCcw size={14} aria-hidden="true" />
                    Try again
                  </button>
                ) : null}
              </div>
            ) : null}

            {answer.followUpPending ? (
              <div className="answer-followup-status" role="status" aria-live="polite">
                <LoaderCircle size={16} className="spinner" aria-hidden="true" />
                <span>{answer.followUpProgress ?? "Updating the diagram and writing the answer…"}</span>
              </div>
            ) : null}

            {allowFollowUps && canFollowUp ? (
              <>
                <form className="answer-followup" onSubmit={handleFollowUpSubmit}>
                  <label className="sr-only" htmlFor="follow-up-input">
                    Ask a follow-up question
                  </label>
                  <CornerDownRight
                    size={16}
                    aria-hidden="true"
                    style={{ color: "var(--muted)", flex: "0 0 auto" }}
                  />
                  <input
                    id="follow-up-input"
                    value={followUpText}
                    onChange={(event) => {
                      setFollowUpText(event.target.value);
                      if (inputError) setInputError(null);
                    }}
                    placeholder="Ask a follow-up question…"
                    autoComplete="off"
                    maxLength={500}
                    aria-invalid={inputError ? true : undefined}
                    aria-describedby={inputError ? "follow-up-error" : undefined}
                    disabled={answer.followUpPending}
                  />
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={answer.followUpPending || followUpText.trim().length < 3}
                    aria-label="Send follow-up question"
                    style={{ minHeight: 38, paddingInline: 12 }}
                  >
                    <ArrowUp size={16} aria-hidden="true" />
                  </button>
                </form>
                {inputError ? (
                  <p id="follow-up-error" className="answer-input-error" role="alert">
                    {inputError}
                  </p>
                ) : null}

                {followUps.length > 0 ? (
                  <>
                    <p className="eyebrow" style={{ marginTop: 18 }}>
                      Related questions
                    </p>
                    <div className="chip-row">
                      {followUps.map((question) => (
                        <button
                          key={question}
                          type="button"
                          className="chip"
                          onClick={() => answer.onFollowUp(question)}
                        >
                          {question}
                        </button>
                      ))}
                    </div>
                  </>
                ) : null}
              </>
            ) : null}

            {allowFollowUps && followUpHint && !answer.followUpPending ? (
              <p className="answer-followup-hint">{followUpHint}</p>
            ) : null}

            {!hasAnswerContent && !answer.initialStreaming && !answer.initialError ? (
              <p className="answer-empty-note">
                No written answer is available for this lesson yet.
              </p>
            ) : null}
          </article>
        </div>
      </div>
    </section>
  );
}
