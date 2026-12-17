"use client";

import { useRef, type KeyboardEvent } from "react";
import type { TemplateChoice } from "@/lib/lessons/input";

export const TEMPLATE_CHOICE_OPTIONS: Array<{
  value: TemplateChoice;
  label: string;
  hint: string;
}> = [
  {
    value: "auto",
    label: "Auto",
    hint: "Let the lesson planner choose the diagram that fits the topic.",
  },
  {
    value: "architecture",
    label: "Architecture",
    hint: "Systems and tools: boxes, connections and where requests travel.",
  },
  {
    value: "sequence",
    label: "Sequence",
    hint: "Conversations and handshakes: messages between participants over time.",
  },
  {
    value: "pipeline",
    label: "Pipeline",
    hint: "Data changing stage by stage, from input to output.",
  },
  {
    value: "loop",
    label: "Loop",
    hint: "A repeating process that circles back until a condition stops it.",
  },
  {
    value: "tree",
    label: "Tree",
    hint: "Hierarchies and classifications that branch into categories.",
  },
];

export function TemplatePicker({
  value,
  onChange,
  legend = "Diagram template",
  compact = false,
  disabled = false,
}: {
  value: TemplateChoice;
  onChange: (value: TemplateChoice) => void;
  legend?: string;
  compact?: boolean;
  disabled?: boolean;
}) {
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const selected = TEMPLATE_CHOICE_OPTIONS.find((option) => option.value === value) ??
    TEMPLATE_CHOICE_OPTIONS[0];

  function focusAndSelect(index: number) {
    const normalized =
      (index + TEMPLATE_CHOICE_OPTIONS.length) % TEMPLATE_CHOICE_OPTIONS.length;
    const option = TEMPLATE_CHOICE_OPTIONS[normalized];
    optionRefs.current[normalized]?.focus();
    onChange(option.value);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLElement>, index: number) {
    if (disabled) return;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      focusAndSelect(index + 1);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      focusAndSelect(index - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusAndSelect(0);
    } else if (event.key === "End") {
      event.preventDefault();
      focusAndSelect(TEMPLATE_CHOICE_OPTIONS.length - 1);
    }
  }

  return (
    <div className={`template-picker ${compact ? "is-compact" : ""}`}>
      <p className="template-legend" id="template-picker-label">
        {legend}
      </p>
      <div
        className="template-options"
        role="radiogroup"
        aria-labelledby="template-picker-label"
      >
        {TEMPLATE_CHOICE_OPTIONS.map((option, index) => {
          const checked = value === option.value;
          return (
            <button
              key={option.value}
              ref={(element) => {
                optionRefs.current[index] = element;
              }}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={checked ? 0 : -1}
              disabled={disabled}
              className={`template-option ${checked ? "is-selected" : ""}`}
              onClick={() => onChange(option.value)}
              onKeyDown={(event) => handleKeyDown(event, index)}
            >
              {option.label}
            </button>
          );
        })}
      </div>
      <p className="template-hint">{selected.hint}</p>
    </div>
  );
}
