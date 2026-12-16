"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { useStore } from "zustand";
import {
  createPlayerStore,
  type PlayerStoreApi,
  type PlayerStoreState,
} from "@/lib/player/store";
import type { StepTiming } from "@/lib/player/timeline";

const PlayerContext = createContext<PlayerStoreApi | null>(null);

export function PlayerProvider({
  lessonKey,
  timings,
  autoPlay = true,
  children,
}: {
  lessonKey: string;
  timings: StepTiming[];
  autoPlay?: boolean;
  children: ReactNode;
}) {
  const [store] = useState(() =>
    createPlayerStore({ lessonKey, timings, autoPlay }),
  );

  return <PlayerContext.Provider value={store}>{children}</PlayerContext.Provider>;
}

export function usePlayerApi(): PlayerStoreApi {
  const store = useContext(PlayerContext);
  if (!store) {
    throw new Error("usePlayerApi must be used inside a PlayerProvider");
  }
  return store;
}

export function usePlayerStore<T>(selector: (state: PlayerStoreState) => T): T {
  const store = usePlayerApi();
  return useStore(store, selector);
}
