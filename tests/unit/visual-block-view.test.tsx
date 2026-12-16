import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { VisualBlockView } from "@/components/theater/VisualBlockView";

describe("VisualBlockView", () => {
  it("renders a key-value table with status and a live TTL countdown", () => {
    render(
      <VisualBlockView
        settledSeconds={12.5}
        block={{
          type: "kv",
          title: "Redis · after SET",
          entries: [
            { key: "cache:/products/42", value: "product JSON", ttlSeconds: 60, status: "stored" },
            { key: "expired-key", value: "gone", status: "miss" },
          ],
          note: "Example TTL.",
        }}
      />,
    );
    expect(screen.getByRole("heading", { name: "Redis · after SET" })).toBeInTheDocument();
    expect(screen.getByText("Stored")).toBeInTheDocument();
    expect(screen.getByText("Miss")).toBeInTheDocument();
    expect(screen.getByText("TTL 48s")).toBeInTheDocument();
    expect(screen.getByText("Example TTL.")).toBeInTheDocument();
  });

  it("shows an empty miss table and a hit row", () => {
    const { rerender } = render(
      <VisualBlockView block={{ type: "kv", title: "Miss", entries: [] }} />,
    );
    expect(screen.getByText(/No value is stored for this key yet/i)).toBeInTheDocument();

    rerender(
      <VisualBlockView
        settledSeconds={5}
        block={{
          type: "kv",
          title: "Cache hit",
          entries: [{ key: "k", value: "v", ttlSeconds: 60, status: "hit" }],
        }}
      />,
    );
    expect(screen.getByText("Hit")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Cache hit" })).toBeInTheDocument();
    expect(screen.getByText("TTL 55s")).toBeInTheDocument();
  });

  it("renders a headers/message card", () => {
    render(
      <VisualBlockView
        block={{
          type: "headers",
          title: "Upgrade request",
          startLine: "GET /chat HTTP/1.1",
          rows: [
            { name: "Upgrade", value: "websocket" },
            { name: "Connection", value: "Upgrade" },
          ],
        }}
      />,
    );
    expect(screen.getByText("Detail on stage")).toBeInTheDocument();
    expect(screen.getByText("GET /chat HTTP/1.1")).toBeInTheDocument();
    expect(screen.getByText("Upgrade", { selector: "dt" })).toBeInTheDocument();
    expect(screen.getByText("Connection", { selector: "dt" })).toBeInTheDocument();
    expect(screen.getByText("websocket")).toBeInTheDocument();
    expect(screen.getByText("Card")).toBeInTheDocument();
  });

  it("renders token chips with ids and semantic kinds", () => {
    render(
      <VisualBlockView
        block={{
          type: "tokens",
          title: "Token IDs",
          tokens: [
            { text: "Why", id: 1042 },
            { text: "Because", kind: "chosen" },
            { text: "<|end|>", kind: "special" },
          ],
          note: "Illustrative IDs.",
        }}
      />,
    );
    expect(screen.getByText("#1042")).toBeInTheDocument();
    const chosen = screen.getByText("Because").closest(".token-chip");
    expect(chosen).toHaveClass("kind-chosen");
    const special = screen.getByText("<|end|>").closest(".token-chip");
    expect(special).toHaveClass("kind-special");
  });

  it("renders vector bars and signed numbers", () => {
    render(
      <VisualBlockView
        block={{
          type: "vectors",
          title: "Vectors",
          rows: [{ label: "tides", values: [0.5, -0.25, 0.125] }],
          note: "Illustrative numbers.",
        }}
      />,
    );
    expect(screen.getByText("tides")).toBeInTheDocument();
    expect(screen.getByText("0.5")).toBeInTheDocument();
    expect(screen.getByText("-0.25")).toBeInTheDocument();
    expect(screen.getByText("0.13")).toBeInTheDocument();
    expect(document.querySelector(".vector-fill.is-negative")).toBeTruthy();
  });

  it("renders an attention heatmap with visible numeric values", () => {
    render(
      <VisualBlockView
        block={{
          type: "heatmap",
          title: "Attention weights · illustrative",
          rowLabels: ["Why", "tides"],
          colLabels: ["Why", "tides"],
          values: [
            [0.35, 0.65],
            [0.8, 0.2],
          ],
          note: "Illustrative weights.",
        }}
      />,
    );
    const table = screen.getByRole("table", { name: /Attention weights.*values/i });
    expect(within(table).getByText("0.35")).toBeInTheDocument();
    expect(within(table).getByText("0.80")).toBeInTheDocument();
    expect(within(table).getByText("0.20")).toBeInTheDocument();
    expect(screen.getByText("Attention heatmap")).toBeInTheDocument();
  });

  it("renders probability bars and marks the chosen item", () => {
    render(
      <VisualBlockView
        block={{
          type: "probabilities",
          title: "Sampled token",
          items: [
            { label: "Because", value: 0.42, chosen: true },
            { label: "They", value: 0.21 },
          ],
        }}
      />,
    );
    expect(screen.getByText("42%")).toBeInTheDocument();
    expect(screen.getByText("21%")).toBeInTheDocument();
    expect(screen.getByText("chosen")).toBeInTheDocument();
    expect(screen.getByText("Because").closest(".prob-item")).toHaveClass("is-chosen");
  });

  it("renders a line chart with an accessible data table", () => {
    render(
      <VisualBlockView
        block={{
          type: "line",
          title: "Training loss · illustrative",
          series: [
            {
              label: "Loss",
              points: [
                { x: 1, y: 2.4 },
                { x: 2, y: 1.9 },
                { x: 3, y: 1.55 },
              ],
            },
          ],
          xLabel: "Training step",
          yLabel: "Loss",
          note: "Illustrative curve.",
        }}
      />,
    );
    expect(screen.getByRole("img", { name: /Training loss/i })).toBeInTheDocument();
    expect(screen.getByText("Line chart")).toBeInTheDocument();
    expect(screen.getByText("Training step")).toBeInTheDocument();
    expect(screen.getByRole("table", { hidden: true, name: /Training loss/i })).toBeInTheDocument();
    const polyline = document.querySelector(".line-chart polyline");
    expect(polyline).toBeTruthy();
    expect(polyline?.getAttribute("points")?.split(" ")).toHaveLength(3);
  });

  it("renders a comparison table", () => {
    render(
      <VisualBlockView
        block={{
          type: "comparison",
          title: "Training vs. answering",
          columns: ["Training", "Answering"],
          rows: [{ label: "Goal", cells: ["Reduce error", "Next token"] }],
          note: "Two jobs.",
        }}
      />,
    );
    expect(screen.getByRole("columnheader", { name: "Training" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Answering" })).toBeInTheDocument();
    expect(screen.getByText("Reduce error")).toBeInTheDocument();
    expect(screen.getByText("Next token")).toBeInTheDocument();
    expect(screen.getByText("Comparison")).toBeInTheDocument();
  });
});
