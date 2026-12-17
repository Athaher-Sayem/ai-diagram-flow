"use client";

import type { CSSProperties } from "react";
import type { VisualBlock } from "@/lib/scene/schema";

const KIND_LABEL: Record<VisualBlock["type"], string> = {
  kv: "Key-value table",
  headers: "Card",
  tokens: "Token chips",
  vectors: "Vector bars",
  heatmap: "Attention heatmap",
  probabilities: "Probability bars",
  line: "Line chart",
  comparison: "Comparison",
};

const SERIES_COLORS = ["#1d4ed8", "#b45309", "#15803d", "#b91c1c"];

const STATUS_LABEL: Record<string, string> = {
  hit: "Hit",
  miss: "Miss",
  stored: "Stored",
  error: "Error",
};

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/0$/, "");
}

function KvBlock({
  block,
  settledSeconds,
}: {
  block: Extract<VisualBlock, { type: "kv" }>;
  settledSeconds: number;
}) {
  if (block.entries.length === 0) {
    return (
      <div className="visual-empty-table">
        <span className="visual-empty-key">empty</span>
        <span>No value is stored for this key yet.</span>
      </div>
    );
  }

  return (
    <div className="visual-table-wrap">
      <table className="visual-table">
        <thead>
          <tr>
            <th scope="col">Key</th>
            <th scope="col">Value</th>
            <th scope="col">State</th>
          </tr>
        </thead>
        <tbody>
          {block.entries.map((entry) => (
            <tr key={`${entry.key}-${entry.value}`}>
              <td>
                <code>{entry.key}</code>
              </td>
              <td>{entry.value}</td>
              <td>
                <div className="kv-state">
                  {entry.status ? (
                    <span className={`kv-badge is-${entry.status}`}>
                      {STATUS_LABEL[entry.status]}
                    </span>
                  ) : null}
                  {typeof entry.ttlSeconds === "number" ? (
                    <span className="kv-ttl">
                      {(() => {
                        if (entry.ttlSeconds === 0) return "TTL expired";
                        const remaining = Math.max(0, Math.ceil(entry.ttlSeconds - settledSeconds));
                        const percent = Math.max(0, Math.min(100, (remaining / entry.ttlSeconds) * 100));
                        return (
                          <>
                            <span className="ttl-label">TTL {remaining}s</span>
                            <span className="ttl-track" aria-hidden="true">
                              <span className="ttl-fill" style={{ width: `${percent}%` }} />
                            </span>
                          </>
                        );
                      })()}
                    </span>
                  ) : null}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function HeadersBlock({ block }: { block: Extract<VisualBlock, { type: "headers" }> }) {
  return (
    <div className="visual-message-card">
      {block.startLine ? <code className="visual-startline">{block.startLine}</code> : null}
      <dl className="visual-header-rows">
        {block.rows.map((row, index) => (
          <div key={`${row.name}-${index}`} className="visual-header-row">
            <dt>{row.name}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function TokensBlock({ block }: { block: Extract<VisualBlock, { type: "tokens" }> }) {
  return (
    <div className="token-row" aria-label="Tokens">
      {block.tokens.map((token, index) => (
        <span
          key={`${token.text}-${index}`}
          className={`token-chip kind-${token.kind ?? "plain"}`}
        >
          <span>{token.text}</span>
          {typeof token.id === "number" ? <span className="token-id">#{token.id}</span> : null}
        </span>
      ))}
    </div>
  );
}

function VectorsBlock({ block }: { block: Extract<VisualBlock, { type: "vectors" }> }) {
  const maxAbs = Math.max(
    1e-9,
    ...block.rows.flatMap((row) => row.values.map((value) => Math.abs(value))),
  );

  return (
    <div className="vector-rows">
      {block.rows.map((row) => (
        <div key={row.label} className="vector-row">
          <span className="vector-label">{row.label}</span>
          <div className="vector-cells">
            {row.values.map((value, index) => (
              <span key={index} className="vector-cell">
                <span className="vector-value">{formatNumber(value)}</span>
                <span className="vector-track" aria-hidden="true">
                  <span
                    className={`vector-fill ${value < 0 ? "is-negative" : ""}`}
                    style={{ width: `${Math.max(4, (Math.abs(value) / maxAbs) * 100)}%` }}
                  />
                </span>
              </span>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function HeatmapBlock({ block }: { block: Extract<VisualBlock, { type: "heatmap" }> }) {
  return (
    <div className="visual-table-wrap">
      <table className="visual-heatmap" aria-label={`${block.title} values`}>
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">From / to</span>
            </th>
            {block.colLabels.map((label) => (
              <th key={label} scope="col">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.values.map((row, rowIndex) => (
            <tr key={block.rowLabels[rowIndex] ?? rowIndex}>
              <th scope="row">{block.rowLabels[rowIndex] ?? `Row ${rowIndex + 1}`}</th>
              {row.map((value, colIndex) => {
                const alpha = 0.06 + Math.min(1, Math.max(0, value)) * 0.84;
                const style: CSSProperties = {
                  backgroundColor: `rgba(29, 78, 216, ${alpha.toFixed(2)})`,
                  color: value > 0.5 ? "#ffffff" : "var(--ink)",
                };
                return (
                  <td key={colIndex} style={style}>
                    {value.toFixed(2)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ProbabilitiesBlock({
  block,
}: {
  block: Extract<VisualBlock, { type: "probabilities" }>;
}) {
  return (
    <ul className="prob-list" aria-label="Next-token probabilities">
      {block.items.map((item) => (
        <li key={item.label} className={`prob-item ${item.chosen ? "is-chosen" : ""}`}>
          <span className="prob-label">
            {item.label}
            {item.chosen ? <span className="visual-chosen">chosen</span> : null}
          </span>
          <span className="prob-track" aria-hidden="true">
            <span className="prob-fill" style={{ width: `${item.value * 100}%` }} />
          </span>
          <span className="prob-value">{Math.round(item.value * 100)}%</span>
        </li>
      ))}
    </ul>
  );
}

function LineBlock({ block }: { block: Extract<VisualBlock, { type: "line" }> }) {
  const allPoints = block.series.flatMap((series) => series.points);
  const xValues = allPoints.map((point) => point.x);
  const yValues = allPoints.map((point) => point.y);
  const minX = Math.min(...xValues);
  const maxX = Math.max(...xValues);
  const minY = Math.min(...yValues);
  const maxY = Math.max(...yValues);
  const spanX = maxX - minX || 1;
  const spanY = maxY - minY || 1;
  const pad = 8;

  const toX = (x: number) => pad + ((x - minX) / spanX) * (360 - pad * 2);
  const toY = (y: number) => 118 - pad - ((y - minY) / spanY) * (118 - pad * 2);

  return (
    <div className="line-chart">
      <svg
        viewBox="0 0 360 118"
        role="img"
        aria-label={`${block.title}: ${block.series
          .map((series) => series.label)
          .join(", ")}`}
      >
        {[0.25, 0.5, 0.75].map((fraction) => (
          <line
            key={fraction}
            x1={pad}
            x2={360 - pad}
            y1={118 * fraction}
            y2={118 * fraction}
            className="line-grid"
          />
        ))}
        {block.series.map((series, index) => (
          <g key={series.label}>
            <polyline
              fill="none"
              stroke={SERIES_COLORS[index % SERIES_COLORS.length]}
              strokeWidth={2.2}
              strokeLinecap="round"
              strokeLinejoin="round"
              points={series.points
                .map((point) => `${toX(point.x).toFixed(1)},${toY(point.y).toFixed(1)}`)
                .join(" ")}
            />
            {series.points.map((point, pointIndex) => (
              <circle
                key={pointIndex}
                cx={toX(point.x)}
                cy={toY(point.y)}
                r={2.6}
                fill={SERIES_COLORS[index % SERIES_COLORS.length]}
              />
            ))}
          </g>
        ))}
      </svg>
      <div className="line-axis-labels">
        <span>{block.xLabel ?? "x"}</span>
        <span>{block.yLabel ?? "y"}</span>
      </div>
      <ul className="line-legend">
        {block.series.map((series, index) => (
          <li key={series.label}>
            <span
              className="line-swatch"
              style={{ backgroundColor: SERIES_COLORS[index % SERIES_COLORS.length] }}
              aria-hidden="true"
            />
            {series.label}
          </li>
        ))}
      </ul>
      <table className="sr-only">
        <caption>{block.title} data</caption>
        <thead>
          <tr>
            <th>Series</th>
            <th>x</th>
            <th>y</th>
          </tr>
        </thead>
        <tbody>
          {block.series.flatMap((series) =>
            series.points.map((point, index) => (
              <tr key={`${series.label}-${index}`}>
                <td>{series.label}</td>
                <td>{point.x}</td>
                <td>{point.y}</td>
              </tr>
            )),
          )}
        </tbody>
      </table>
    </div>
  );
}

function ComparisonBlock({
  block,
}: {
  block: Extract<VisualBlock, { type: "comparison" }>;
}) {
  return (
    <div className="visual-table-wrap">
      <table className="visual-table visual-comparison">
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">Aspect</span>
            </th>
            {block.columns.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.rows.map((row) => (
            <tr key={row.label}>
              <th scope="row">{row.label}</th>
              {row.cells.map((cell, index) => (
                <td key={index}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function VisualBlockView({
  block,
  settledSeconds = 0,
  variant = "stage",
}: {
  block: VisualBlock;
  settledSeconds?: number;
  variant?: "stage" | "figure";
}) {
  return (
    <div className={`visual-block ${variant === "figure" ? "is-figure" : ""}`}>
      <div className="visual-head">
        <div>
          <p className="eyebrow" style={{ fontSize: 9.5 }}>
            {variant === "figure" ? "Figure" : "Detail on stage"}
          </p>
          <h3 className="visual-title">{block.title}</h3>
        </div>
        <span className="visual-kind">{KIND_LABEL[block.type]}</span>
      </div>

      <div className="visual-body">
        {block.type === "kv" ? <KvBlock block={block} settledSeconds={settledSeconds} /> : null}
        {block.type === "headers" ? <HeadersBlock block={block} /> : null}
        {block.type === "tokens" ? <TokensBlock block={block} /> : null}
        {block.type === "vectors" ? <VectorsBlock block={block} /> : null}
        {block.type === "heatmap" ? <HeatmapBlock block={block} /> : null}
        {block.type === "probabilities" ? <ProbabilitiesBlock block={block} /> : null}
        {block.type === "line" ? <LineBlock block={block} /> : null}
        {block.type === "comparison" ? <ComparisonBlock block={block} /> : null}
      </div>

      {block.note ? <p className="visual-note">{block.note}</p> : null}
    </div>
  );
}
