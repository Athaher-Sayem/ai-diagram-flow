import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DiagramPlate } from "@/components/diagrams/DiagramPlate";
import { buildPlateModel } from "@/lib/scene/plate";
import { TINY_POSITIONED, TINY_SCENE } from "../fixtures/positioned-scene";

describe("buildPlateModel", () => {
  it("projects nodes, edges and active/failed states from a positioned scene", () => {
    const model = buildPlateModel(TINY_POSITIONED, { activeStepIndex: 0 });
    expect(model.nodes).toHaveLength(2);
    expect(model.edges).toHaveLength(2);
    expect(model.viewBox).toEqual({
      x: TINY_POSITIONED.bounds.x - 28,
      y: TINY_POSITIONED.bounds.y - 28,
      width: TINY_POSITIONED.bounds.width + 56,
      height: TINY_POSITIONED.bounds.height + 56,
    });
    expect(model.nodes.map((node) => node.label)).toEqual(["API", "Worker"]);
    expect(model.nodes.every((node) => node.active)).toBe(true);
    expect(model.edges.find((edge) => edge.id === "api-worker")?.active).toBe(true);
    expect(model.edges.find((edge) => edge.id === "worker-api")?.active).toBe(false);
    expect(model.edges[0].label).toBe("job");
    expect(model.edges[0].path).toContain("M ");
  });

  it("handles no active step, out-of-range indices and missing bounds", () => {
    const none = buildPlateModel(TINY_POSITIONED);
    expect(none.nodes.every((node) => !node.active)).toBe(true);

    const clamped = buildPlateModel(TINY_POSITIONED, { activeStepIndex: 999 });
    const lastStep = TINY_SCENE.steps[TINY_SCENE.steps.length - 1];
    expect(clamped.nodes.find((node) => node.id === "worker")?.active).toBe(
      lastStep.activeNodes.includes("worker"),
    );

    const emptyBounds = buildPlateModel(
      { ...TINY_POSITIONED, bounds: { x: 0, y: 0, width: 0, height: 0 } },
      { activeStepIndex: 0 },
    );
    expect(emptyBounds.viewBox).toEqual({ x: -28, y: -28, width: 696, height: 416 });
  });
});

describe("DiagramPlate", () => {
  it("renders an accessible deterministic SVG blueprint plate", () => {
    const { container, rerender } = render(
      <DiagramPlate positioned={TINY_POSITIONED} activeStepIndex={0} />,
    );
    const svg = screen.getByRole("img", { name: `${TINY_SCENE.title} diagram` });
    expect(svg).toBeInTheDocument();
    expect(svg).toHaveAttribute("viewBox");
    expect(screen.getByText("API")).toBeInTheDocument();
    expect(screen.getByText("Worker")).toBeInTheDocument();
    expect(screen.getByText("job")).toBeInTheDocument();
    expect(container.querySelectorAll(".plate-node")).toHaveLength(2);
    expect(container.querySelectorAll(".plate-node.is-active")).toHaveLength(2);
    expect(container.querySelectorAll(".plate-edge")).toHaveLength(2);
    const firstViewBox = svg.getAttribute("viewBox");

    rerender(
      <DiagramPlate
        positioned={TINY_POSITIONED}
        activeStepIndex={0}
        className="custom-plate"
        title="Custom title"
      />,
    );
    expect(screen.getByRole("img", { name: "Custom title diagram" })).toHaveAttribute(
      "viewBox",
      firstViewBox,
    );
    expect(container.querySelector(".diagram-plate")).toHaveClass("custom-plate");
  });
});
