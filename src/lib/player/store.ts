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
};

export type PlayerStoreApi = StoreApi<PlayerStoreState>;

export type CreatePlayerStoreOptions = {
  lessonKey: string;
  timings: StepTiming[];
  autoPlay?: boolean;
  speed?: PlayerSpeed;
};

/** Creates an isolated player store; one lesson mounts one store. */
export function createPlayerStore({
  lessonKey,
  timings,
  autoPlay = true,
  speed = 1,
}: CreatePlayerStoreOptions): PlayerStoreApi {
  return createStore<PlayerStoreState>()((set, get) => ({
    timings,
    state: createInitialState(lessonKey, { autoPlay, speed }),

    tick: (deltaMs) => {
      const { state, timings: currentTimings } = get();
      const next = advance(state, currentTimings, deltaMs);
      if (next !== state) set({ state: next });
    },
    togglePlay: () => set((store) => ({ state: togglePlay(store.state, store.timings) })),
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
  }));
}
