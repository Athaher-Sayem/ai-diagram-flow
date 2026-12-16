import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { PlayerProvider } from "@/components/theater/PlayerProvider";
import { TransportBar } from "@/components/theater/TransportBar";
import { buildTimeline, type StepTiming } from "@/lib/player/timeline";
import { layoutScene, type PositionedScene } from "@/lib/scene/layout";
import { makeValidScene } from "../fixtures/scenes";

const scene = makeValidScene();
let positioned: PositionedScene;
let timings: StepTiming[];

beforeAll(async () => {
  positioned = await layoutScene(scene);
  timings = buildTimeline(scene);
});

function renderTransport(options: { autoPlay?: boolean; onToggleTheater?: () => void } = {}) {
  return render(
    <PlayerProvider lessonKey="test-lesson" timings={timings} autoPlay={options.autoPlay ?? false}>
      <TransportBar positioned={positioned} onToggleTheater={options.onToggleTheater} />
    </PlayerProvider>,
  );
}

describe("interactive transport bar", () => {
  it("starts on the title shot with the right controls disabled and enabled", () => {
    renderTransport();

    expect(screen.getByRole("heading", { level: 2, name: scene.title })).toBeInTheDocument();
    expect(screen.getByText(/Intro · 6 steps/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous step" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next step" })).toBeEnabled();
    expect(screen.getByRole("button", { name: /Playback speed 1x/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Enter theater fullscreen/i })).toBeDisabled();

    const slider = screen.getByRole("slider");
    expect(slider).toHaveValue("1");
    expect(slider).toHaveAttribute("aria-valuetext", "Title shot");
    expect(screen.getByText("00/6")).toBeInTheDocument();
  });

  it("steps through finished frames while paused, forward and backward, and returns to the title", async () => {
    const user = userEvent.setup();
    renderTransport();

    await user.click(screen.getByRole("button", { name: "Next step" }));
    expect(screen.getByRole("heading", { level: 2, name: scene.steps[0].title })).toBeInTheDocument();
    expect(screen.getByText(/Step 1 of 6/i, { selector: "strong" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous step" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Next step" }));
    expect(screen.getByRole("heading", { level: 2, name: scene.steps[1].title })).toBeInTheDocument();
    expect(screen.getByRole("slider")).toHaveValue("2");

    await user.click(screen.getByRole("button", { name: "Previous step" }));
    expect(screen.getByRole("heading", { level: 2, name: scene.steps[0].title })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Previous step" }));
    expect(screen.getByRole("heading", { level: 2, name: scene.title })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous step" })).toBeDisabled();
  });

  it("scrubs the timeline to the finished state of a step and pauses", () => {
    renderTransport();
    const slider = screen.getByRole("slider");

    fireEvent.change(slider, { target: { value: "3" } });

    expect(screen.getByRole("heading", { level: 2, name: scene.steps[2].title })).toBeInTheDocument();
    expect(screen.getByText(/Step 3 of 6/i, { selector: "strong" })).toBeInTheDocument();
    expect(slider).toHaveAttribute("aria-valuetext", `Step 3 of 6: ${scene.steps[2].title}`);
    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();
    expect(screen.getByText("03/6")).toBeInTheDocument();
  });

  it("plays from the title, shows the pause control, and starts steps from the beginning on Next", async () => {
    const user = userEvent.setup();
    renderTransport();

    await user.click(screen.getByRole("button", { name: "Play" }));
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Next step" }));
    expect(screen.getByRole("heading", { level: 2, name: scene.steps[0].title })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();
    expect(screen.getByText("01/6")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Next step" }));
    expect(screen.getByRole("heading", { level: 2, name: scene.steps[1].title })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Pause" }));
    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();
  });

  it("ends on the recap with Replay, then restarts into a playing title shot", async () => {
    const user = userEvent.setup();
    renderTransport();

    fireEvent.change(screen.getByRole("slider"), { target: { value: "6" } });
    expect(screen.getByRole("heading", { level: 2, name: scene.steps[5].title })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Next step" }));
    expect(screen.getByRole("button", { name: "Replay lesson" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next step" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Previous step" })).toBeEnabled();
    expect(screen.getByText("06/6")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Replay lesson" }));
    expect(screen.getByRole("heading", { level: 2, name: scene.title })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();
    expect(screen.getByText("00/6")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Pause" }));
    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();
  });

  it("cycles speed through 0.5x, 1x, 1.5x and 2x", async () => {
    const user = userEvent.setup();
    renderTransport();

    const speed = () => screen.getByRole("button", { name: /Playback speed/i });
    expect(speed()).toHaveTextContent("1x");
    await user.click(speed());
    expect(speed()).toHaveTextContent("1.5x");
    expect(speed()).toHaveAttribute("aria-label", "Playback speed 1.5x. Click to change.");
    await user.click(speed());
    expect(speed()).toHaveTextContent("2x");
    await user.click(speed());
    expect(speed()).toHaveTextContent("0.5x");
    await user.click(speed());
    expect(speed()).toHaveTextContent("1x");
  });

  it("restarts from the title shot and calls the theater toggle when provided", async () => {
    const user = userEvent.setup();
    const onToggleTheater = vi.fn();
    renderTransport({ onToggleTheater });

    fireEvent.change(screen.getByRole("slider"), { target: { value: "4" } });
    expect(screen.getByRole("heading", { level: 2, name: scene.steps[3].title })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Restart from the title shot" }));
    expect(screen.getByRole("heading", { level: 2, name: scene.title })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();

    const theaterButton = screen.getByRole("button", { name: /Enter theater fullscreen/i });
    expect(theaterButton).toBeEnabled();
    await user.click(theaterButton);
    expect(onToggleTheater).toHaveBeenCalledTimes(1);
  });
});
