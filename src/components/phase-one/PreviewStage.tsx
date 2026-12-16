"use client";

import {
  CircleAlert,
  Database,
  FileText,
  Globe,
  Plug,
  RotateCcw,
  Route,
  Shield,
} from "lucide-react";

type PreviewStageProps = {
  state: "playing" | "finished" | "error";
  onRetry: () => void;
  onReplay: () => void;
  onExplain: () => void;
};

const PREVIEW_NODES = [
  { id: "env", label: ".env", role: "Holds REDIS_URL", x: 12, y: 16, Icon: FileText, active: false },
  { id: "client", label: "Redis client", role: "Opens one connection", x: 13, y: 38, Icon: Plug, active: false },
  { id: "redis", label: "Redis", role: "In-memory cache", x: 72, y: 21, Icon: Database, active: true },
  { id: "browser", label: "Browser", role: "Sends the request", x: 11, y: 72, Icon: Globe, active: false },
  { id: "middleware", label: "Middleware", role: "Checks cache first", x: 40, y: 60, Icon: Shield, active: true },
  { id: "handler", label: "Route handler", role: "Builds the response", x: 40, y: 84, Icon: Route, active: false },
  { id: "database", label: "Database", role: "Stores the source data", x: 74, y: 76, Icon: Database, active: false },
] as const;

function StageMap() {
  return (
    <>
      <div className="preview-map preview-map-desktop" aria-hidden="true">
        <svg
          className="preview-wires"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          focusable="false"
        >
          <line x1="12" y1="16" x2="13" y2="38" className="preview-wire" />
          <line x1="13" y1="38" x2="72" y2="21" className="preview-wire" />
          <line x1="11" y1="72" x2="40" y2="60" className="preview-wire" />
          <line x1="72" y1="21" x2="40" y2="60" className="preview-wire is-active" />
          <line x1="40" y1="60" x2="40" y2="84" className="preview-wire" />
          <line x1="40" y1="84" x2="74" y2="76" className="preview-wire" />
        </svg>

        {PREVIEW_NODES.map(({ id, label, role, x, y, Icon, active }) => (
          <div
            key={id}
            className={`preview-node ${active ? "is-active" : ""}`}
            style={{ left: `${x}%`, top: `${y}%` }}
          >
            <span className="preview-node-icon" aria-hidden="true">
              <Icon size={16} />
            </span>
            <span style={{ minWidth: 0 }}>
              <span className="preview-node-label">{label}</span>
              <span className="preview-node-role">{role}</span>
            </span>
          </div>
        ))}

        <div className="preview-packet is-response" style={{ left: "55%", top: "38.5%" }}>
          <span className="preview-packet-dot" />
          nil (miss)
        </div>

        <div className="preview-key-card">
          <span className="eyebrow">Example key</span>
          <code>cache:/products/42</code>
        </div>
      </div>

      <div className="preview-map-mobile" aria-hidden="true">
        <div className="preview-mobile-row">
          <div className="preview-node is-active">
            <span className="preview-node-icon">
              <Database size={16} />
            </span>
            <span>
              <span className="preview-node-label">Redis</span>
              <span className="preview-node-role">In-memory cache</span>
            </span>
          </div>
          <div className="preview-mobile-arrow">
            <span className="preview-packet is-response">
              <span className="preview-packet-dot" />
              nil (miss)
            </span>
          </div>
          <div className="preview-node is-active">
            <span className="preview-node-icon">
              <Shield size={16} />
            </span>
            <span>
              <span className="preview-node-label">Middleware</span>
              <span className="preview-node-role">Checks cache first</span>
            </span>
          </div>
        </div>
        <p className="preview-mobile-caption">
          The camera follows the two active blocks. Other blocks stay quiet off-screen.
        </p>
      </div>
    </>
  );
}

export function PreviewStage({ state, onRetry, onReplay, onExplain }: PreviewStageProps) {
  const failed = state === "error";

  return (
    <section className="panel stage-panel" aria-label="Theater stage">
      <div className="stage-chrome">
        <span className="stage-chrome-left">
          <span className={`stage-dot ${failed ? "is-paused" : ""}`} aria-hidden="true" />
          <span className="stage-label">
            Theater stage ·{" "}
            <strong>
              {failed ? "Unavailable" : state === "finished" ? "Recap" : "Redis caching"}
            </strong>
          </span>
        </span>
        <span className="template-chip">Architecture</span>
      </div>

      <div className="stage-surface">
        <span className="stage-frame-corner tl" aria-hidden="true" />
        <span className="stage-frame-corner bl" aria-hidden="true" />

        <div className="stage-content preview-stage-content">
          {failed ? (
            <div className="state-panel" role="alert">
              <div className="state-inner">
                <div className="state-icon" aria-hidden="true">
                  <CircleAlert size={25} />
                </div>
                <h2 className="state-title">The diagram could not be built</h2>
                <p className="state-text">
                  The scene did not pass its checks, so we did not show a broken animation. Your
                  written answer is still available below. You can retry the stage on its own.
                </p>
                <div className="state-actions">
                  <button type="button" className="btn btn-primary" onClick={onRetry}>
                    <RotateCcw size={16} aria-hidden="true" />
                    Retry diagram
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <>
              <StageMap />
              {state === "finished" ? (
                <div className="recap-overlay" role="status">
                  <div className="state-inner">
                    <div className="state-icon is-success" aria-hidden="true">
                      <span style={{ fontFamily: "var(--font-mono-stack)", fontSize: 13 }}>✓</span>
                    </div>
                    <p className="eyebrow">Curtain call</p>
                    <h2 className="state-title" style={{ marginTop: 8 }}>
                      That&apos;s the whole trip.
                    </h2>
                    <p className="state-text">
                      Redis was down, so the request fell back to the database — and the user still
                      got their data. The cache is a speed boost, not a single point of failure.
                    </p>
                    <div className="state-actions">
                      <button type="button" className="btn btn-primary" onClick={onReplay}>
                        <RotateCcw size={16} aria-hidden="true" />
                        Replay scene
                      </button>
                      <button type="button" className="btn btn-outline" onClick={onExplain}>
                        Read the written answer
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
