"use client";

export type PreviewState =
  | "empty"
  | "generating"
  | "playing"
  | "finished"
  | "error"
  | "history";

const PREVIEW_STATES: { id: PreviewState; label: string }[] = [
  { id: "empty", label: "Empty" },
  { id: "generating", label: "Generating" },
  { id: "playing", label: "Playing" },
  { id: "finished", label: "Finished" },
  { id: "error", label: "Error" },
  { id: "history", label: "History" },
];

type PreviewSwitcherProps = {
  state: PreviewState;
  onChange: (state: PreviewState) => void;
};

/**
 * Phase 1 only: lets a reviewer jump between every static screen state.
 * Removed when the live generating/playing/history flows land.
 */
export function PreviewSwitcher({ state, onChange }: PreviewSwitcherProps) {
  return (
    <div className="preview-bar" role="group" aria-label="Preview static screen states">
      <span className="preview-bar-label">Preview state</span>
      {PREVIEW_STATES.map((item) => (
        <button
          key={item.id}
          type="button"
          className="preview-tab"
          aria-pressed={state === item.id}
          onClick={() => onChange(item.id)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
