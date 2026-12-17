import { createStore, type StoreApi } from "zustand/vanilla";
import {
  advance,
  clearSelectedNode,
  createInitialState,
  nextStep,
  prevStep,
  restart,
  scrubToStep,
  selectNode,
  setSpeed,
  togglePlay,
  type PlayerSpeed,
  type PlayerState,
} from "./engine";
import type { StepTiming } from "./timeline";

export type PlayerStoreState = {
  timings: StepTiming[];
  state: PlayerState;
  /** Incremented by lesson shortcuts to ask the stage to recenter its viewport. */
  recenterSignal: number;
  tick: (deltaMs: number) => void;
  togglePlay: () => void;
  next: () => void;
  prev: () => void;
  restart: () => void;
  scrubTo: (stepIndex: number) => void;
  setSpeed: (speed: PlayerSpeed) => void;
  selectNode: (nodeId: string) => void;
  clearSelectedNode: () => void;
  pause: () => void;
  requestRecenter: () => void;
};

export type PlayerStoreApi = StoreApi<PlayerStoreState>;

export type CreatePlayerStoreOptions = {
  lessonKey: string;
  timings: StepTiming[];
  autoPlay?: boolean;
  speed?: PlayerSpeed;
  /** When provided, starts paused on that step's settled frame (read-along mode). */
  initialStepIndex?: number;
};

/** Creates an isolated player store; one lesson mounts one store. */
export function createPlayerStore({
  lessonKey,
  timings,
  autoPlay = true,
  speed = 1,
  initialStepIndex,
}: CreatePlayerStoreOptions): PlayerStoreApi {
  const initialState = createInitialState(lessonKey, {
    autoPlay: initialStepIndex === undefined ? autoPlay : false,
    speed,
  });
  return createStore<PlayerStoreState>()((set, get) => ({
    timings,
    state:
      initialStepIndex === undefined
        ? initialState
        : scrubToStep(initialState, timings, initialStepIndex),
    recenterSignal: 0,

    tick: (deltaMs) => {
      const { state, timings: currentTimings } = get();
      const next = advance(state, currentTimings, deltaMs);
      if (next !== state) set({ state: next });
    },
    togglePlay: () =>
      set((store) => {
        const next = togglePlay(store.state, store.timings);
        // Pressing Play on a settled step frame replays that step from its start
        // instead of skipping straight to the next step.
        if (
          next.status === "playing" &&
          next.cursor >= 0 &&
          next.cursor < store.timings.length &&
          next.elapsedMs >= store.timings[next.cursor].totalMs
        ) {
          return { state: { ...next, elapsedMs: 0 } };
        }
        return { state: next };
      }),
    next: () => set((store) => ({ state: nextStep(store.state, store.timings) })),
    prev: () => set((store) => ({ state: prevStep(store.state, store.timings) })),
    restart: () => set((store) => ({ state: restart(store.state) })),
    scrubTo: (stepIndex) =>
      set((store) => ({ state: scrubToStep(store.state, store.timings, stepIndex) })),
    setSpeed: (nextSpeed) => set((store) => ({ state: setSpeed(store.state, nextSpeed) })),
    selectNode: (nodeId) => set((store) => ({ state: selectNode(store.state, nodeId) })),
    clearSelectedNode: () =>
      set((store) => ({ state: clearSelectedNode(store.state) })),
    pause: () =>
      set((store) =>
        store.state.status === "playing"
          ? { state: { ...store.state, status: "paused" } }
          : {},
      ),
    requestRecenter: () => set((store) => ({ recenterSignal: store.recenterSignal + 1 })),
  }));
}
