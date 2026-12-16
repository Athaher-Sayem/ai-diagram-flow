import { describe, expect, it } from "vitest";
import {
  advance,
  clearSelectedNode,
  computePlayerView,
  createInitialState,
  nextStep,
  prevStep,
  restart,
  scrubToStep,
  selectNode,
  setSpeed,
  togglePlay,
  type PlayerState,
} from "@/lib/player/engine";
import { TITLE_DURATION_MS, buildTimeline, type StepTiming } from "@/lib/player/timeline";
import { makeValidScene } from "../fixtures/scenes";

const scene = makeValidScene();
const timings: StepTiming[] = buildTimeline(scene);

function playingState(autoPlay = true): PlayerState {
  return createInitialState("lesson-1", { autoPlay });
}

function atStartOfStep(index: number, autoPlay = true): PlayerState {
  let state = advance(playingState(autoPlay), timings, TITLE_DURATION_MS);
  for (let i = 0; i < index; i += 1) {
    state = advance(state, timings, timings[i].totalMs);
  }
  expect(state.cursor).toBe(index);
  expect(state.elapsedMs).toBe(0);
  return state;
}

describe("player state machine", () => {
  it("starts on the 2 second title shot and auto-plays by default", () => {
    const state = playingState();
    expect(state.cursor).toBe(-1);
    expect(state.elapsedMs).toBe(0);
    expect(state.status).toBe("playing");
    expect(state.speed).toBe(1);
    expect(state.finished).toBe(false);
    expect(state.selectedNodeId).toBeNull();
    expect(TITLE_DURATION_MS).toBe(2000);

    const paused = playingState(false);
    expect(paused.status).toBe("paused");
  });

  it("moves from the title shot into step 1 and carries leftover time", () => {
    const state = advance(playingState(), timings, 2500);
    expect(state.cursor).toBe(0);
    expect(state.elapsedMs).toBe(500);
    expect(state.status).toBe("playing");
  });

  it("advances across step boundaries and reaches the recap after the last step", () => {
    let state = atStartOfStep(0);
    const totalFirst = timings[0].totalMs;

    state = advance(state, timings, totalFirst - 100);
    expect(state.cursor).toBe(0);
    expect(state.elapsedMs).toBe(totalFirst - 100);

    state = advance(state, timings, 100);
    expect(state.cursor).toBe(1);
    expect(state.elapsedMs).toBe(0);

    const allTime = TITLE_DURATION_MS + timings.reduce((sum, timing) => sum + timing.totalMs, 0);
    state = advance(playingState(), timings, allTime);
    expect(state.finished).toBe(true);
    expect(state.status).toBe("paused");
    expect(state.cursor).toBe(scene.steps.length - 1);
    expect(state.elapsedMs).toBe(timings[timings.length - 1].totalMs);

    // Nothing moves after the recap.
    const afterEnd = advance(state, timings, 50_000);
    expect(afterEnd).toEqual(state);
  });

  it("pause freezes time and play resumes from exactly the same point", () => {
    let state = advance(atStartOfStep(0), timings, 900);
    state = togglePlay(state);
    expect(state.status).toBe("paused");
    const frozen = advance(state, timings, 5000);
    expect(frozen.elapsedMs).toBe(900);
    expect(frozen).toEqual(state);

    state = togglePlay(state);
    expect(state.status).toBe("playing");
    state = advance(state, timings, 100);
    expect(state.elapsedMs).toBe(1000);
  });

  it("applies playback speed to all animation and wait time without changing stored time", () => {
    let state = atStartOfStep(0);
    state = setSpeed(state, 2);
    expect(state.speed).toBe(2);
    state = advance(state, timings, 500);
    expect(state.elapsedMs).toBe(1000);

    state = setSpeed(state, 0.5);
    state = advance(state, timings, 1000);
    expect(state.elapsedMs).toBe(1500);

    state = setSpeed(state, 1.5);
    state = advance(state, timings, 100);
    expect(state.elapsedMs).toBe(1650);
  });

  it("Next during playback starts the next step from its beginning; while paused it shows the next step's finished frame", () => {
    let playing = advance(atStartOfStep(0), timings, 500);
    playing = nextStep(playing, timings);
    expect(playing.cursor).toBe(1);
    expect(playing.elapsedMs).toBe(0);
    expect(playing.status).toBe("playing");
    expect(playing.finished).toBe(false);

    let paused = togglePlay(atStartOfStep(0));
    paused = nextStep(paused, timings);
    expect(paused.cursor).toBe(1);
    expect(paused.elapsedMs).toBe(timings[1].totalMs);
    expect(paused.status).toBe("paused");
    expect(paused.finished).toBe(false);

    let pausedTitle = playingState(false);
    pausedTitle = nextStep(pausedTitle, timings);
    expect(pausedTitle.cursor).toBe(0);
    expect(pausedTitle.elapsedMs).toBe(timings[0].totalMs);

    let playingTitle = playingState(true);
    playingTitle = nextStep(playingTitle, timings);
    expect(playingTitle.cursor).toBe(0);
    expect(playingTitle.elapsedMs).toBe(0);
    expect(playingTitle.status).toBe("playing");
  });

  it("Next on the last step opens the recap; Next on the recap stays put", () => {
    let last = atStartOfStep(scene.steps.length - 1);
    last = advance(last, timings, 500);
    last = nextStep(last, timings);
    expect(last.finished).toBe(true);
    expect(last.status).toBe("paused");
    expect(last.cursor).toBe(scene.steps.length - 1);
    expect(last.elapsedMs).toBe(timings[timings.length - 1].totalMs);

    expect(nextStep(last, timings)).toEqual(last);
  });

  it("Previous while playing restarts the previous step; while paused it shows its finished frame", () => {
    let playing = advance(atStartOfStep(1), timings, 700);
    playing = prevStep(playing, timings);
    expect(playing.cursor).toBe(0);
    expect(playing.elapsedMs).toBe(0);
    expect(playing.status).toBe("playing");

    let paused = togglePlay(advance(atStartOfStep(2), timings, 0));
    paused = prevStep(paused, timings);
    expect(paused.cursor).toBe(1);
    expect(paused.elapsedMs).toBe(timings[1].totalMs);
    expect(paused.status).toBe("paused");

    let fromRecap = nextStep(atStartOfStep(scene.steps.length - 1), timings);
    fromRecap = prevStep(fromRecap, timings);
    expect(fromRecap.finished).toBe(false);
    expect(fromRecap.cursor).toBe(scene.steps.length - 1);
    expect(fromRecap.elapsedMs).toBe(timings[timings.length - 1].totalMs);
    expect(fromRecap.status).toBe("paused");
  });

  it("Previous on the first step returns to the title shot and stops at the beginning", () => {
    const fromFirst = prevStep(atStartOfStep(0), timings);
    expect(fromFirst.cursor).toBe(-1);
    expect(fromFirst.elapsedMs).toBe(0);
    expect(fromFirst.status).toBe("playing");

    expect(prevStep(fromFirst, timings)).toEqual(fromFirst);
  });

  it("Replay from the recap and Restart both return to a playing title shot while keeping speed", () => {
    let last = atStartOfStep(scene.steps.length - 1);
    last = setSpeed(last, 1.5);
    last = nextStep(last, timings);
    expect(last.finished).toBe(true);

    const replayed = togglePlay(last, timings);
    expect(replayed.cursor).toBe(-1);
    expect(replayed.elapsedMs).toBe(0);
    expect(replayed.finished).toBe(false);
    expect(replayed.status).toBe("playing");
    expect(replayed.speed).toBe(1.5);

    const restarted = restart({ ...last, selectedNodeId: null });
    expect(restarted.cursor).toBe(-1);
    expect(restarted.elapsedMs).toBe(0);
    expect(restarted.status).toBe("playing");
    expect(restarted.speed).toBe(1.5);
  });

  it("scrubbing the timeline shows the finished state of that step and pauses", () => {
    let state = advance(atStartOfStep(0), timings, 600);
    state = scrubToStep(state, timings, 3);
    expect(state.cursor).toBe(3);
    expect(state.elapsedMs).toBe(timings[3].totalMs);
    expect(state.status).toBe("paused");
    expect(state.finished).toBe(false);

    expect(scrubToStep(state, timings, 99).cursor).toBe(scene.steps.length - 1);
    expect(scrubToStep(state, timings, -5).cursor).toBe(0);

    const fromRecap = scrubToStep(
      nextStep(atStartOfStep(scene.steps.length - 1), timings),
      timings,
      2,
    );
    expect(fromRecap.finished).toBe(false);
    expect(fromRecap.cursor).toBe(2);
    expect(fromRecap.elapsedMs).toBe(timings[2].totalMs);
  });

  it("clicking a node pauses and explains it; closing keeps the player paused", () => {
    const state = advance(atStartOfStep(1), timings, 900);
    const selected = selectNode(state, "api");
    expect(selected.status).toBe("paused");
    expect(selected.selectedNodeId).toBe("api");
    expect(selected.elapsedMs).toBe(state.elapsedMs);

    const switched = selectNode(selected, "worker");
    expect(switched.selectedNodeId).toBe("worker");

    const cleared = clearSelectedNode(selected);
    expect(cleared.selectedNodeId).toBeNull();
    expect(cleared.status).toBe("paused");

    const resumed = togglePlay(selected);
    expect(resumed.status).toBe("playing");
    expect(resumed.selectedNodeId).toBeNull();
  });
});

describe("player view selectors", () => {
  it("hides everything during the title shot", () => {
    const state = playingState();
    const view = computePlayerView(state, scene, timings);
    expect(view.showTitle).toBe(true);
    expect(view.phase).toBe("title");
    expect(view.currentStep).toBeNull();
    expect(view.stepNumber).toBe(0);
    expect(view.settled).toBe(false);
    expect(view.activePacket).toBeNull();
    expect(Object.values(view.nodes).every((node) => node.status === "hidden" && !node.visible)).toBe(true);
    expect(Object.values(view.edges).every((edge) => edge.status === "hidden" && !edge.visible)).toBe(true);
  });

  it("brings in new blocks and draws their arrows between 0.4s and 0.8s, after the camera move", () => {
    let state = atStartOfStep(0);
    let view = computePlayerView(state, scene, timings);
    expect(view.phase).toBe("camera");
    expect(view.cameraProgress).toBe(0);
    expect(view.nodes.api.status).toBe("hidden");

    state = advance(state, timings, 600);
    view = computePlayerView(state, scene, timings);
    expect(view.phase).toBe("enter");
    expect(view.enterProgress).toBeCloseTo(0.5);
    expect(view.nodes.api.status).toBe("entering");
    expect(view.nodes.api.opacity).toBeCloseTo(0.5);
    expect(view.nodes.api.scale).toBeCloseTo(0.95);
    expect(view.nodes.worker.status).toBe("entering");
    expect(view.nodes.db.status).toBe("hidden");
    expect(view.edges["api-worker"].status).toBe("entering");
    expect(view.edges["api-worker"].drawProgress).toBeCloseTo(0.5);
    expect(view.edges["worker-api"].status).toBe("entering");
    expect(view.edges["worker-db"].status).toBe("hidden");
  });

  it("makes active blocks glow, labels one packet at a time, and pulses the receiver when it arrives", () => {
    let state = advance(atStartOfStep(0), timings, 1000);
    let view = computePlayerView(state, scene, timings);
    expect(view.phase).toBe("packet");
    expect(view.nodes.api.status).toBe("active");
    expect(view.nodes.worker.status).toBe("active");
    expect(view.nodes.db.status).toBe("hidden");
    expect(view.activePacket).toMatchObject({ index: 0, edgeId: "api-worker", label: "new job", type: "request" });
    expect(view.activePacket!.progress).toBeCloseTo(200 / 1200);
    expect(view.edges["api-worker"].status).toBe("active");
    expect(view.edges["worker-api"].status).toBe("waiting");

    // First packet arrives at 2.0s; second starts immediately.
    state = advance(atStartOfStep(0), timings, 2000);
    view = computePlayerView(state, scene, timings);
    expect(view.activePacket).toMatchObject({ index: 1, edgeId: "worker-api", label: "queued", type: "response" });
    expect(view.activePacket!.progress).toBe(0);
    expect(view.nodes.worker.pulse).toBe(0);
    expect(view.nodes.api.pulse).toBeNull();

    state = advance(atStartOfStep(0), timings, 2200);
    view = computePlayerView(state, scene, timings);
    expect(view.nodes.worker.pulse).toBeCloseTo(0.5);
    expect(view.activePacket!.progress).toBeCloseTo(200 / 1200);

    // Second packet arrives at 3.2s; the receiver begins pulsing and packets are done.
    state = advance(atStartOfStep(0), timings, 3200);
    view = computePlayerView(state, scene, timings);
    expect(view.phase).toBe("pulse");
    expect(view.activePacket).toBeNull();
    expect(view.nodes.api.pulse).toBe(0);
    expect(view.nodes.worker.pulse).toBeNull();
    expect(view.settled).toBe(false);

    state = advance(atStartOfStep(0), timings, 3600);
    view = computePlayerView(state, scene, timings);
    expect(view.phase).toBe("hold");
    expect(view.settled).toBe(true);
    expect(view.settledSeconds).toBe(0);
    expect(view.nodes.api.pulse).toBeNull();
  });

  it("marks previously revealed blocks as waiting (35%) or done (70%) based on whether they return later", () => {
    // Step 2 (index 1): api is not active now but returns in steps 4 and 5 → waiting.
    const step2 = advance(atStartOfStep(1), timings, 1000);
    let view = computePlayerView(step2, scene, timings);
    expect(view.nodes.api.status).toBe("waiting");
    expect(view.nodes.api.opacity).toBe(0.35);
    expect(view.nodes.db.status).toBe("active");
    expect(view.nodes.worker.status).toBe("active");
    expect(view.edges["api-worker"].status).toBe("waiting");
    expect(view.edges["worker-db"].status).toBe("active");

    // Construct a case where a block has played its last part: make db disappear after step 2.
    const shorter = makeValidScene();
    shorter.steps[3].activeNodes = ["api", "worker"];
    shorter.steps[4].activeNodes = ["api", "worker"];
    shorter.steps[4].packets = [{ edge: "worker-api", label: "status", type: "success" }];
    shorter.steps[5].activeNodes = ["api", "worker"];
    const shorterTimings = buildTimeline(shorter);
    let state = advance(playingState(), shorterTimings, TITLE_DURATION_MS);
    state = advance(state, shorterTimings, shorterTimings[0].totalMs);
    state = advance(state, shorterTimings, shorterTimings[1].totalMs);
    state = advance(state, shorterTimings, shorterTimings[2].totalMs);
    state = advance(state, shorterTimings, 500); // step 4: api & worker active, db no longer used
    view = computePlayerView(state, shorter, shorterTimings);
    expect(view.nodes.db.status).toBe("done");
    expect(view.nodes.db.opacity).toBe(0.7);
  });

  it("marks a failed block and edge at the error arrival, with a text failure label", () => {
    let state = atStartOfStep(2);
    state = advance(state, timings, 1500);
    let view = computePlayerView(state, scene, timings);
    expect(view.nodes.db.failed).toBe(false);
    expect(view.nodes.worker.status).toBe("active");
    expect(view.activePacket).toMatchObject({ edgeId: "db-worker", type: "error" });
    expect(view.edges["db-worker"].status).toBe("active");
    expect(view.edges["db-worker"].failed).toBe(false);

    state = advance(atStartOfStep(2), timings, 2000);
    view = computePlayerView(state, scene, timings);
    expect(view.nodes.db.status).toBe("failed");
    expect(view.nodes.db.failed).toBe(true);
    expect(view.nodes.worker.status).toBe("active");
    expect(view.edges["db-worker"].status).toBe("failed");
    expect(view.edges["db-worker"].failed).toBe(true);
    expect(view.edges["db-worker"].failureLabel).toBe("write failed");
    expect(view.activePacket).toBeNull();
    expect(view.nodes.db.pulse).toBeNull();

    // Failure belongs to its step; the next step recomputes normal states.
    state = advance(atStartOfStep(3), timings, 1000);
    view = computePlayerView(state, scene, timings);
    expect(view.nodes.db.failed).toBe(false);
    expect(view.nodes.db.visible).toBe(true);
  });

  it("shows the finished recap with every block lit and no travelling packets", () => {
    const allTime = TITLE_DURATION_MS + timings.reduce((sum, timing) => sum + timing.totalMs, 0);
    const state = advance(playingState(), timings, allTime);
    const view = computePlayerView(state, scene, timings);
    expect(state.finished).toBe(true);
    expect(view.finished).toBe(true);
    expect(view.phase).toBe("recap");
    expect(view.showTitle).toBe(false);
    expect(view.settled).toBe(true);
    expect(view.activePacket).toBeNull();
    expect(view.stepNumber).toBe(scene.steps.length);
    for (const node of Object.values(view.nodes)) {
      expect(node.visible).toBe(true);
      expect(node.status).toBe("done");
      expect(node.opacity).toBe(0.7);
    }
    for (const edge of Object.values(view.edges)) {
      expect(edge.visible).toBe(true);
      expect(edge.status).toBe("done");
    }
  });
});
