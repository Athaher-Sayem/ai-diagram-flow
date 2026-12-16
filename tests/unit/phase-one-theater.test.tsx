import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { PhaseOneTheater } from "@/components/PhaseOneTheater";

function previewButton(label: string) {
  return within(screen.getByRole("group", { name: /preview static screen states/i })).getByRole(
    "button",
    { name: label },
  );
}

describe("Phase 1 static theater", () => {
  it("opens on the empty state with the hero prompt and three instant examples", () => {
    render(<PhaseOneTheater />);

    expect(
      screen.getByRole("heading", { name: /see what happens behind the scenes/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /topic or study material/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /generate an animated lesson/i })).toBeDisabled();

    const examples = screen.getAllByRole("button", { name: /play the example/i });
    expect(examples).toHaveLength(3);
    expect(screen.getByRole("button", { name: /play the example: redis caching/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /play the example: websocket/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /play the example: how an ai model answers/i })).toBeInTheDocument();
  });

  it("starts from an example card and shows the theater, why panel, controls and answer", async () => {
    const user = userEvent.setup();
    render(<PhaseOneTheater />);

    await user.click(screen.getByRole("button", { name: /play the example: redis caching/i }));

    expect(screen.getByRole("heading", { name: "Cache miss" })).toBeInTheDocument();
    expect(screen.getAllByText(/step 7 of 12/i).length).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { name: "Why this step" })).toBeInTheDocument();
    expect(screen.getByText(/before asking the database/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /play or pause/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /previous step/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /next step/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /enter theater fullscreen/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /how redis caching works behind the scenes/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /when redis is down/i })).toBeInTheDocument();
  });

  it("can view every preview state from the state switcher", async () => {
    const user = userEvent.setup();
    render(<PhaseOneTheater />);

    await user.click(previewButton("Generating"));
    expect(screen.getByText("Planning the explanation")).toBeInTheDocument();
    expect(screen.getByText("Checking it")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /building your scene/i })).toBeInTheDocument();

    await user.click(previewButton("Playing"));
    expect(screen.getByRole("heading", { name: "Cache miss" })).toBeInTheDocument();

    await user.click(previewButton("Finished"));
    expect(screen.getByRole("heading", { name: /that's the whole trip/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /replay scene/i })).toBeInTheDocument();
    expect(screen.getByText(/related questions/i)).toBeInTheDocument();

    await user.click(previewButton("Error"));
    expect(
      screen.getByRole("heading", { name: /the diagram could not be built/i }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /retry diagram/i }).length).toBeGreaterThan(0);
    expect(screen.getByText(/complete written answer is ready below/i)).toBeInTheDocument();

    await user.click(previewButton("History"));
    expect(screen.getByRole("heading", { name: "History", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("What happens when you open a website")).toBeInTheDocument();

    await user.click(previewButton("Empty"));
    expect(
      screen.getByRole("heading", { name: /see what happens behind the scenes/i }),
    ).toBeInTheDocument();
  });

  it("keeps the written answer available when only the diagram failed", async () => {
    const user = userEvent.setup();
    render(<PhaseOneTheater />);

    await user.click(previewButton("Error"));
    expect(screen.getByRole("heading", { name: /how redis caching works behind the scenes/i })).toBeInTheDocument();
    expect(screen.getByText(/The animated diagram could not be built/i)).toBeInTheDocument();

    await user.click(screen.getAllByRole("button", { name: /retry diagram/i })[0]);
    expect(screen.getByRole("heading", { name: /building your scene/i })).toBeInTheDocument();
  });

  it("switches between the why and code tabs for the mobile inspector", async () => {
    const user = userEvent.setup();
    render(<PhaseOneTheater />);
    await user.click(screen.getByRole("button", { name: /play the example: redis caching/i }));

    const whyTab = screen.getByRole("tab", { name: "Why this step" });
    const codeTab = screen.getByRole("tab", { name: "Code" });
    expect(whyTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel", { name: "Why this step" })).toHaveAttribute(
      "data-mobile-hidden",
      "false",
    );
    expect(screen.getByRole("tabpanel", { name: "Code" })).toHaveAttribute(
      "data-mobile-hidden",
      "true",
    );

    await user.click(codeTab);
    expect(codeTab).toHaveAttribute("aria-selected", "true");
    const codePanel = screen.getByRole("tabpanel", { name: "Code" });
    expect(codePanel).toHaveAttribute("data-mobile-hidden", "false");
    expect(
      within(codePanel).getByText("if (cached) return res.json(JSON.parse(cached));"),
    ).toBeInTheDocument();
  });

  it("shows history from the header and lets the reader close it again", async () => {
    const user = userEvent.setup();
    render(<PhaseOneTheater />);

    await user.click(
      within(screen.getByRole("banner")).getByRole("button", { name: /history/i }),
    );
    expect(screen.getByRole("heading", { name: "History", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("Redis caching", { selector: "span" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(
      screen.getByRole("heading", { name: /see what happens behind the scenes/i }),
    ).toBeInTheDocument();
  });
});
