import { describe, expect, it } from "vitest";
import { createPlayerStore } from "@/lib/player/store";
import { buildTimeline } from "@/lib/player/timeline";
import { makeValidScene } from "../fixtures/scenes";

const scene = makeValidScene();
const timings = buildTimeline(scene);

function makeStore(autoPlay = true) {
  return createPlayerStore({ lessonKey: "lesson-store-1", timings, autoPlay });
}

describe("player store", () => {
  it("starts with the supplied timings and auto-play option", () => {
    const playing = makeStore(true);
    expect(playing.getState().timings).toBe(timings);
    expect(playing.getState().state.status).toBe("playing");
    expect(playing.getState().state.cursor).toBe(-1);

    const paused = makeStore(false);
    expect(paused.getState().state.status).toBe("paused");
  });

  it("advances time while playing and ignores ticks while paused", () => {
    const store = makeStore(true);
    store.getState().tick(500);
    expect(store.getState().state.elapsedMs).toBe(500);

    store.getState().togglePlay();
    expect(store.getState().state.status).toBe("paused");
    const pausedState = store.getState().state;

    store.getState().tick(400);
    expect(store.getState().state).toBe(pausedState);
    expect(store.getState().state.elapsedMs).toBe(500);
  });

  it("starts paused on a chosen step for read-along mode and replays it from the start", () => {
    const store = createPlayerStore({
      lessonKey: "lesson-read-along",
      timings,
      autoPlay: true,
      initialStepIndex: 2,
    });
    expect(store.getState().state.status).toBe("paused");
    expect(store.getState().state.cursor).toBe(2);
    expect(store.getState().state.elapsedMs).toBe(timings[2].totalMs);
    expect(store.getState().state.finished).toBe(false);

    store.getState().togglePlay();
    expect(store.getState().state.status).toBe("playing");
    expect(store.getState().state.cursor).toBe(2);
    expect(store.getState().state.elapsedMs).toBe(0);

    store.getState().pause();
    store.getState().restart();
    expect(store.getState().state.cursor).toBe(-1);

    // Out-of-range indices clamp to the valid step range.
    const clamped = createPlayerStore({
      lessonKey: "lesson-clamped",
      timings,
      initialStepIndex: 999,
    });
    expect(clamped.getState().state.cursor).toBe(timings.length - 1);
  });

  it("exposes a recenter signal that lesson shortcuts can bump", () => {
    const store = makeStore(false);
    expect(store.getState().recenterSignal).toBe(0);
    store.getState().requestRecenter();
    expect(store.getState().recenterSignal).toBe(1);
    store.getState().requestRecenter();
    expect(store.getState().recenterSignal).toBe(2);
  });

  it("drives every transport action through the engine", () => {
    const store = makeStore(true);
    store.getState().pause();
    expect(store.getState().state.status).toBe("paused");
    const paused = store.getState().state;
    store.getState().pause();
    expect(store.getState().state).toBe(paused);

    store.getState().next();
    expect(store.getState().state.cursor).toBe(0);
    store.getState().next();
    expect(store.getState().state.cursor).toBe(1);
    store.getState().prev();
    expect(store.getState().state.cursor).toBe(0);

    store.getState().scrubTo(2);
    expect(store.getState().state.cursor).toBe(2);
    store.getState().setSpeed(2);
    expect(store.getState().state.speed).toBe(2);

    store.getState().selectNode("api");
    expect(store.getState().state.selectedNodeId).toBe("api");
    store.getState().clearSelectedNode();
    expect(store.getState().state.selectedNodeId).toBeNull();

    store.getState().togglePlay();
    expect(store.getState().state.status).toBe("playing");
    store.getState().restart();
    expect(store.getState().state.cursor).toBe(-1);
    expect(store.getState().state.elapsedMs).toBe(0);
    expect(store.getState().state.finished).toBe(false);
  });
});
