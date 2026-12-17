"use client";

import { ArrowRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent, type KeyboardEvent } from "react";
import type { TemplateChoice } from "@/lib/lessons/input";
import { TemplatePicker } from "./TemplatePicker";

const SUGGESTED_TOPICS = [
  "How DNS resolves a domain name",
  "How a database index speeds up a query",
  "How OAuth 2.0 authorization code flow works",
];

export function LandingHero() {
  const router = useRouter();
  const inputId = useId();
  const errorId = useId();
  const [topic, setTopic] = useState("");
  const [template, setTemplate] = useState<TemplateChoice>("auto");
  const [error, setError] = useState<string | null>(null);

  function submit() {
    const value = topic.trim();
    if (!value) {
      setError("Enter a topic or paste study material first.");
      return;
    }
    setError(null);
    const params = new URLSearchParams({ topic: value });
    if (template !== "auto") params.set("template", template);
    router.push(`/new?${params.toString()}`);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submit();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  }

  return (
    <div className="landing-hero">
      <form className="landing-prompt" onSubmit={handleSubmit} role="search" aria-label="Start a new lesson">
        <label className="landing-prompt-label" htmlFor={inputId}>
          What should we make clear?
        </label>
        <div className="landing-prompt-box">
          <textarea
            id={inputId}
            value={topic}
            onChange={(event) => {
              setTopic(event.target.value);
              if (error) setError(null);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Type a topic, or paste study notes on the first line…"
            rows={2}
            maxLength={18_000}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
          />
          <div className="landing-prompt-actions">
            <button type="submit" className="btn btn-primary landing-submit">
              Create lesson
              <ArrowRight size={17} aria-hidden="true" />
            </button>
          </div>
        </div>
        {error ? (
          <p id={errorId} className="field-error" role="alert">
            {error}
          </p>
        ) : null}

        <TemplatePicker value={template} onChange={setTemplate} legend="Diagram template" />

        <div className="suggested-topics" aria-label="Suggested topics">
          <span className="suggested-label">Try one:</span>
          {SUGGESTED_TOPICS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              className="topic-chip"
              onClick={() => {
                setTopic(suggestion);
                setError(null);
              }}
            >
              {suggestion}
            </button>
          ))}
        </div>
        <p className="landing-fineprint">
          Press <kbd>Enter</kbd> to start. The model returns a validated scene script; our own stage draws every
          block, arrow and figure.
        </p>
      </form>
    </div>
  );
}
