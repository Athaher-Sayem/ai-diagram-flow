import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { LandingHero } from "@/components/landing/LandingHero";
import {
  TEMPLATE_CHOICE_OPTIONS,
  TemplatePicker,
} from "@/components/landing/TemplatePicker";
import type { TemplateChoice } from "@/lib/lessons/input";

const routerPush = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: routerPush }),
}));

function PickerHarness({ initial = "auto" as TemplateChoice, disabled = false }) {
  const [value, setValue] = useState<TemplateChoice>(initial);
  return <TemplatePicker value={value} onChange={setValue} disabled={disabled} />;
}

describe("TemplatePicker", () => {
  it("renders a labelled radio group with Auto selected and a hint for the choice", () => {
    render(<PickerHarness />);
    const group = screen.getByRole("radiogroup", { name: "Diagram template" });
    expect(group).toBeInTheDocument();
    expect(screen.getAllByRole("radio")).toHaveLength(TEMPLATE_CHOICE_OPTIONS.length);
    const auto = screen.getByRole("radio", { name: "Auto" });
    expect(auto).toHaveAttribute("aria-checked", "true");
    expect(auto).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("radio", { name: "Tree" })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText(/Let the lesson planner choose/i)).toBeInTheDocument();
  });

  it("selects with clicks and arrow keys and updates the hint", () => {
    render(<PickerHarness />);
    fireEvent.click(screen.getByRole("radio", { name: "Sequence" }));
    expect(screen.getByRole("radio", { name: "Sequence" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText(/Conversations and handshakes/i)).toBeInTheDocument();

    const sequence = screen.getByRole("radio", { name: "Sequence" });
    sequence.focus();
    fireEvent.keyDown(sequence, { key: "ArrowRight" });
    expect(screen.getByRole("radio", { name: "Pipeline" })).toHaveAttribute("aria-checked", "true");
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: "Pipeline" }));

    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(screen.getByRole("radio", { name: "Tree" })).toHaveAttribute("aria-checked", "true");
    fireEvent.keyDown(document.activeElement!, { key: "Home" });
    expect(screen.getByRole("radio", { name: "Auto" })).toHaveAttribute("aria-checked", "true");
    fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
    expect(screen.getByRole("radio", { name: "Tree" })).toHaveAttribute("aria-checked", "true");
  });

  it("does not change selection while disabled", () => {
    render(<PickerHarness initial="loop" disabled />);
    const loop = screen.getByRole("radio", { name: "Loop" });
    expect(loop).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("radio", { name: "Tree" }));
    expect(loop).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "Tree" })).toBeDisabled();
  });
});

describe("LandingHero", () => {
  it("validates empty input, fills from suggestions and navigates with topic and template", () => {
    routerPush.mockClear();
    render(<LandingHero />);
    const input = screen.getByLabelText("What should we make clear?");
    fireEvent.click(screen.getByRole("button", { name: /Create lesson/i }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Enter a topic or paste study material first.",
    );
    expect(routerPush).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "How DNS resolves a domain name" }));
    expect(input).toHaveValue("How DNS resolves a domain name");
    fireEvent.click(screen.getByRole("button", { name: /Create lesson/i }));
    expect(routerPush).toHaveBeenLastCalledWith(
      "/new?topic=How+DNS+resolves+a+domain+name",
    );

    fireEvent.change(input, { target: { value: "How a loop works" } });
    fireEvent.click(screen.getByRole("radio", { name: "Loop" }));
    fireEvent.click(screen.getByRole("button", { name: /Create lesson/i }));
    expect(routerPush).toHaveBeenLastCalledWith(
      "/new?topic=How+a+loop+works&template=loop",
    );
  });

  it("submits with Enter but not Shift+Enter", () => {
    routerPush.mockClear();
    render(<LandingHero />);
    const input = screen.getByLabelText("What should we make clear?");
    fireEvent.change(input, { target: { value: "How DNS works" } });
    fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    expect(routerPush).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(routerPush).toHaveBeenCalledWith("/new?topic=How+DNS+works");
  });
});
