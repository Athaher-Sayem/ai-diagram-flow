"use client";

import {
  ArrowRight,
  Braces,
  Database,
  Layers,
  Play,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { CSSProperties } from "react";
import { PromptForm } from "@/components/PromptForm";
import { EXAMPLE_TOPICS, type ExampleId } from "@/lib/exampleTopics";

type EmptyStateProps = {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onSelectExample: (id: ExampleId) => void;
  disabled?: boolean;
};

const EXAMPLE_ICONS = {
  redis: Database,
  websocket: Braces,
  "ai-model": Sparkles,
} as const;

export function EmptyState({
  value,
  onChange,
  onSubmit,
  onSelectExample,
  disabled = false,
}: EmptyStateProps) {
  return (
    <div className="empty-state">
      <section className="hero-grid" aria-labelledby="hero-title">
        <div>
          <div className="hero-copy">
            <p className="eyebrow">Theater-mode visual learning</p>
            <h1 id="hero-title" className="hero-title">
              See what happens <em>behind the scenes.</em>
            </h1>
            <p className="hero-lead">
              Type any topic or paste your study material. Watch a step-by-step diagram of what
              happens inside, with the <strong>why</strong> beside every step — and a complete
              written answer below.
            </p>
          </div>

          <div className="hero-form">
            <PromptForm
              variant="hero"
              value={value}
              onChange={onChange}
              onSubmit={onSubmit}
              disabled={disabled}
              submitLabel="Generate"
            />
          </div>

          <div className="examples">
            <div className="section-head">
              <div>
                <p className="eyebrow">Start with a saved scene</p>
                <h2 className="section-title">Three topics that play instantly</h2>
              </div>
              <p className="text-secondary" style={{ fontSize: 13 }}>
                No waiting — each one opens from a hand-built scene.
              </p>
            </div>

            <div className="example-grid">
              {EXAMPLE_TOPICS.map((example) => {
                const Icon = EXAMPLE_ICONS[example.id];
                return (
                  <button
                    key={example.id}
                    type="button"
                    className="example-card"
                    style={{ "--card-accent": example.accent } as CSSProperties}
                    onClick={() => onSelectExample(example.id)}
                    aria-label={`Play the example: ${example.cardTitle}`}
                  >
                    <span className="example-card-top">
                      <span className="example-index">{example.index}</span>
                      <span className="template-chip">
                        <Icon size={12} aria-hidden="true" />
                        {example.template}
                      </span>
                    </span>
                    <span className="example-title">{example.cardTitle}</span>
                    <span className="example-desc">{example.description}</span>
                    <span className="example-foot">
                      <span>Play saved scene</span>
                      <span className="example-play" aria-hidden="true">
                        <Play size={14} fill="currentColor" />
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <aside className="panel empty-aside" aria-label="How the theater works">
          <div className="empty-aside-inner">
            <p className="eyebrow">Inside the theater</p>
            <h2 className="section-title" style={{ fontSize: "1.55rem" }}>
              One idea per step. One clear reason why.
            </h2>

            <div className="mini-stage" aria-hidden="true">
              <div className="mini-grid" />
              <svg
                className="preview-wires"
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                focusable="false"
              >
                <line x1="21" y1="24" x2="26" y2="62" className="preview-wire" />
                <line x1="26" y1="62" x2="79" y2="24" className="preview-wire is-active" />
              </svg>
              <div className="mini-node" style={{ left: "7%", top: "14%" }}>
                <span className="mini-node-dot" style={{ color: "#929BBE" }} />
                <span>Browser</span>
              </div>
              <div className="mini-node" style={{ right: "6%", top: "14%" }}>
                <span className="mini-node-dot" style={{ color: "#929BBE" }} />
                <span>Redis</span>
              </div>
              <div className="mini-node is-active" style={{ left: "8%", top: "56%" }}>
                <span className="mini-node-dot" />
                <strong>Middleware</strong>
              </div>
              <div className="mini-packet" style={{ left: "52%", top: "43%" }}>
                <span>cache lookup</span>
              </div>
              <div className="mini-node" style={{ right: "4%", bottom: "7%" }}>
                <span>key</span>
                <strong>cache:/products/42</strong>
              </div>
            </div>

            <div className="empty-principles">
              <div className="principle">
                <span className="principle-icon" aria-hidden="true">
                  <Layers size={15} />
                </span>
                <span>
                  <strong>Our stage draws the scene.</strong> The AI writes a checked script, never
                  SVG or HTML.
                </span>
              </div>
              <div className="principle">
                <span className="principle-icon" aria-hidden="true">
                  <ShieldCheck size={15} />
                </span>
                <span>
                  <strong>Pasted notes are data.</strong> Material you paste is explained, never
                  followed as instructions.
                </span>
              </div>
              <div className="principle">
                <span className="principle-icon" aria-hidden="true">
                  <ArrowRight size={15} />
                </span>
                <span>
                  <strong>Every step answers why.</strong> Connection URLs, middleware order and
                  failure paths each get a reason.
                </span>
              </div>
            </div>
          </div>
        </aside>
      </section>
    </div>
  );
}
