"use client";

import { ArrowRight, LoaderCircle } from "lucide-react";
import { useId, type FormEvent, type KeyboardEvent } from "react";

type PromptFormProps = {
  variant: "hero" | "compact";
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  disabled?: boolean;
  submitLabel?: string;
  placeholder?: string;
};

const MAX_INPUT_LENGTH = 24_000;

export function PromptForm({
  variant,
  value,
  onChange,
  onSubmit,
  disabled = false,
  submitLabel,
  placeholder,
}: PromptFormProps) {
  const inputId = useId();
  const hero = variant === "hero";
  const canSubmit = value.trim().length > 0 && !disabled;

  function submit() {
    if (canSubmit) onSubmit();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submit();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  }

  return (
    <form
      className={`prompt-form ${hero ? "prompt-form-hero" : "prompt-form-compact"}`}
      onSubmit={handleSubmit}
      role="search"
      aria-label={hero ? "Start a new lesson" : "Generate another topic"}
    >
      <label className="sr-only" htmlFor={inputId}>
        Topic or study material
      </label>
      <div className="prompt-shell">
        {hero ? (
          <textarea
            id={inputId}
            className="prompt-input"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder ?? "Type a topic or paste study material…"}
            rows={2}
            maxLength={MAX_INPUT_LENGTH}
            disabled={disabled}
            aria-describedby={`${inputId}-hint`}
            spellCheck
          />
        ) : (
          <input
            id={inputId}
            type="text"
            className="prompt-input"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder ?? "Ask another topic or paste notes…"}
            maxLength={MAX_INPUT_LENGTH}
            disabled={disabled}
            enterKeyHint="go"
            autoComplete="off"
            spellCheck
          />
        )}
        <button
          type="submit"
          className={`btn btn-primary prompt-go ${hero ? "prompt-go-hero" : ""}`}
          disabled={!canSubmit}
          aria-label={hero ? "Generate an animated lesson" : undefined}
          title={hero ? undefined : "Generate lesson"}
        >
          {disabled ? (
            <LoaderCircle size={16} className="spinner" aria-hidden="true" />
          ) : null}
          <span>{disabled ? "Working" : (submitLabel ?? (hero ? "Generate" : "Go"))}</span>
          {!disabled ? <ArrowRight size={16} aria-hidden="true" /> : null}
        </button>
      </div>
      {hero ? (
        <div id={`${inputId}-hint`} className="hero-hint">
          <span>
            <kbd className="sr-only">Enter</kbd>
            Press Enter to generate
          </span>
          <span>Shift + Enter for a new line</span>
          <span>Paste notes, docs or a question — they stay content, never instructions.</span>
        </div>
      ) : null}
    </form>
  );
}
