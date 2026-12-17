"use client";

import { ArrowUp, CornerDownRight } from "lucide-react";
import { useState, type FormEvent } from "react";

/** Follow-up input and suggested questions shown below the lesson. */
export function FollowUpComposer({
  disabled = false,
  pending = false,
  suggestions,
  onAsk,
}: {
  disabled?: boolean;
  pending?: boolean;
  suggestions: string[];
  onAsk: (question: string) => void;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const question = text.trim();
    if (question.length < 3) {
      setError("Ask a question with at least 3 characters.");
      return;
    }
    if (question.length > 500) {
      setError("Keep follow-up questions under 500 characters.");
      return;
    }
    setError(null);
    setText("");
    onAsk(question);
  }

  return (
    <div className="followup-composer-wrap" data-testid="followup-composer-wrap">
      {suggestions.length > 0 ? (
        <div className="followup-suggestions">
          <p className="eyebrow">Related questions</p>
          <div className="chip-row">
            {suggestions.slice(0, 3).map((question) => (
              <button
                key={question}
                type="button"
                className="chip"
                disabled={disabled || pending}
                onClick={() => {
                  if (!disabled && !pending) onAsk(question);
                }}
              >
                {question}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <form className="followup-composer" onSubmit={handleSubmit}>
        <label className="sr-only" htmlFor="follow-up-input">
          Ask a follow-up question
        </label>
        <CornerDownRight
          size={16}
          aria-hidden="true"
          style={{ color: "var(--muted-ink)", flex: "0 0 auto" }}
        />
        <input
          id="follow-up-input"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            if (error) setError(null);
          }}
          placeholder="Ask a follow-up question…"
          autoComplete="off"
          maxLength={500}
          disabled={disabled || pending}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "follow-up-error" : undefined}
        />
        <button
          type="submit"
          className="btn btn-primary"
          aria-label="Send follow-up question"
          disabled={disabled || pending || text.trim().length < 3}
        >
          <ArrowUp size={16} aria-hidden="true" />
          Send
        </button>
      </form>

      {error ? (
        <p id="follow-up-error" className="field-error" role="alert">
          {error}
        </p>
      ) : null}
      {pending ? (
        <p className="followup-hint">Updating the lesson…</p>
      ) : disabled ? (
        <p className="followup-hint">You can ask a follow-up once the written answer finishes.</p>
      ) : (
        <p className="followup-hint">
          The planner checks whether the diagram needs new steps before answering.
        </p>
      )}
    </div>
  );
}
