"use client";

import { useEffect } from "react";
import { usePlayerApi, usePlayerStore } from "./PlayerProvider";

/**
 * Advances the player clock while playing. Deltas are capped so returning to
 * a background tab never skips several steps at once.
 */
export function PlayerClock() {
  const api = usePlayerApi();
  const active = usePlayerStore(
    (store) => store.state.status === "playing" && !store.state.finished,
  );

  useEffect(() => {
    if (!active) return;
    let frame = 0;
    let last = performance.now();

    const loop = (now: number) => {
      const delta = Math.min(100, Math.max(0, now - last));
      last = now;
      api.getState().tick(delta);
      frame = requestAnimationFrame(loop);
    };

    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [active, api]);

  return null;
}
