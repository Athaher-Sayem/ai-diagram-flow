import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { InspectorPanel } from "@/components/theater/InspectorPanel";
import { makeValidScene } from "../fixtures/scenes";

const scene = makeValidScene();

describe("InspectorPanel", () => {
  it("shows the intro placeholder while the title shot plays", () => {
    render(<InspectorPanel step={null} stepNumber={0} settled={false} />);
    expect(screen.getByRole("heading", { name: "Why this step" })).toBeInTheDocument();
    expect(screen.getByText("Intro")).toBeInTheDocument();
    expect(screen.getByText(/title shot is playing now/i)).toBeInTheDocument();
    expect(screen.getByText(/No code yet/i)).toBeInTheDocument();
  });

  it("shows the step narration and why, with code highlights only after settling", () => {
    const step = scene.steps[0];
    const { rerender } = render(<InspectorPanel step={step} stepNumber={1} settled={false} />);

    expect(screen.getByText("Step 1")).toBeInTheDocument();
    expect(screen.getByText(step.narration)).toBeInTheDocument();
    expect(screen.getByText(step.why)).toBeInTheDocument();
    expect(screen.getByText("api.js")).toBeInTheDocument();
    expect(screen.getByText(/Line highlights appear once this step's animations finish/i)).toBeInTheDocument();
    expect(document.querySelectorAll(".code-line.is-highlighted")).toHaveLength(0);

    rerender(<InspectorPanel step={step} stepNumber={1} settled />);
    expect(screen.getByText(/highlighted lines are the ones causing what is on the stage/i)).toBeInTheDocument();
    expect(document.querySelectorAll(".code-line.is-highlighted")).toHaveLength(1);
  });

  it("says when a step has no code and when code has no highlighted lines", () => {
    const noCodeStep = scene.steps[3];
    const { rerender } = render(<InspectorPanel step={noCodeStep} stepNumber={4} settled />);
    expect(screen.getByText(/No code needed for this step/i)).toBeInTheDocument();

    const step = structuredClone(scene.steps[0]);
    step.code!.highlight = [];
    rerender(<InspectorPanel step={step} stepNumber={1} settled />);
    expect(screen.getByText(/no highlighted lines/i)).toBeInTheDocument();
  });

  it("switches between Why and Code tabs on mobile and supports arrow keys", async () => {
    const user = userEvent.setup();
    render(<InspectorPanel step={scene.steps[0]} stepNumber={1} settled />);

    const whyTab = screen.getByRole("tab", { name: "Why this step" });
    const codeTab = screen.getByRole("tab", { name: "Code" });
    const whyPanel = screen.getByRole("tabpanel", { name: "Why this step" });
    const codePanel = screen.getByRole("tabpanel", { name: "Code" });

    expect(whyTab).toHaveAttribute("aria-selected", "true");
    expect(whyPanel).toHaveAttribute("data-mobile-hidden", "false");
    expect(codePanel).toHaveAttribute("data-mobile-hidden", "true");

    await user.click(codeTab);
    expect(codeTab).toHaveAttribute("aria-selected", "true");
    expect(codePanel).toHaveAttribute("data-mobile-hidden", "false");
    expect(within(codePanel).getByText("await queue.add('resize', job);")).toBeInTheDocument();
    expect(within(codePanel).getByText("res.json({ ok: true });")).toBeInTheDocument();

    codeTab.focus();
    await user.keyboard("{ArrowLeft}");
    expect(whyTab).toHaveAttribute("aria-selected", "true");
    expect(whyTab).toHaveFocus();

    await user.keyboard("{ArrowRight}");
    expect(codeTab).toHaveAttribute("aria-selected", "true");
    expect(codeTab).toHaveFocus();
  });
});
