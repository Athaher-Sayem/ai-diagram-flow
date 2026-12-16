"use client";

import { ArrowRight, Clock, History, Plus, X } from "lucide-react";

export type HistoryEntry = {
  id: string;
  topic: string;
  template: string;
  stepCount: number;
  when: string;
  summary?: string;
};

type HistoryPanelProps = {
  entries: HistoryEntry[];
  loading?: boolean;
  error?: string | null;
  onSelect: (id: string) => void;
  onClose: () => void;
  onNew: () => void;
};

export function HistoryPanel({
  entries,
  loading = false,
  error = null,
  onSelect,
  onClose,
  onNew,
}: HistoryPanelProps) {
  return (
    <section className="panel history-panel" aria-labelledby="history-title">
      <div className="history-head">
        <div>
          <p className="eyebrow">Your saved lessons</p>
          <h1 id="history-title" className="section-title" style={{ fontSize: "1.75rem" }}>
            History
          </h1>
          <p className="text-secondary" style={{ marginTop: 6, fontSize: 14 }}>
            Reopen an earlier topic without calling the AI again.
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-primary" onClick={onNew}>
            <Plus size={16} aria-hidden="true" />
            New lesson
          </button>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            <X size={16} aria-hidden="true" />
            Close
          </button>
        </div>
      </div>

      {loading ? (
        <div className="history-empty" role="status">
          <History size={22} aria-hidden="true" />
          <p>Loading your history…</p>
        </div>
      ) : null}

      {!loading && error ? (
        <div className="history-empty" role="alert">
          <History size={22} aria-hidden="true" />
          <p>{error}</p>
        </div>
      ) : null}

      {!loading && !error && entries.length === 0 ? (
        <div className="history-empty">
          <History size={22} aria-hidden="true" />
          <p>No saved lessons yet. Generate a lesson and it will show up here.</p>
          <button type="button" className="btn btn-outline" onClick={onNew}>
            Start with a topic
          </button>
        </div>
      ) : null}

      {!loading && !error && entries.length > 0 ? (
        <ul className="history-list">
          {entries.map((entry) => (
            <li key={entry.id}>
              <button
                type="button"
                className="history-item"
                onClick={() => onSelect(entry.id)}
              >
                <span className="history-icon" aria-hidden="true">
                  <History size={17} />
                </span>
                <span style={{ minWidth: 0, flex: "1 1 auto" }}>
                  <span
                    style={{
                      display: "block",
                      fontFamily: "var(--font-display-stack)",
                      fontSize: 16,
                      fontWeight: 600,
                      letterSpacing: "-0.015em",
                    }}
                  >
                    {entry.topic}
                  </span>
                  {entry.summary ? (
                    <span
                      style={{
                        display: "block",
                        marginTop: 3,
                        color: "var(--muted)",
                        fontSize: 13,
                      }}
                    >
                      {entry.summary}
                    </span>
                  ) : null}
                  <span className="history-meta">
                    <span>{entry.template}</span>
                    <span>{entry.stepCount} steps</span>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                      <Clock size={11} aria-hidden="true" />
                      {entry.when}
                    </span>
                  </span>
                </span>
                <ArrowRight size={17} aria-hidden="true" style={{ flex: "0 0 auto", color: "var(--muted)" }} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
