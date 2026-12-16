import { getStepPackets, type Scene, type SceneStep } from "@/lib/scene/schema";

/** Duration of the opening title shot, in 1x timeline milliseconds. */
export const TITLE_DURATION_MS = 2000;
/** 0.0 → 0.4s: camera moves to the active blocks and the title changes. */
export const CAMERA_END_MS = 400;
/** 0.4 → 0.8s: new blocks enter, arrows draw, narration appears. */
export const ENTER_START_MS = 400;
export const ENTER_END_MS = 800;
/** 0.8 → 2.0s: each packet travels for 1.2 seconds; several packets play in sequence. */
export const PACKET_TRAVEL_MS = 1200;
/** 2.0 → 2.4s: the receiver pulses and its table or card updates. */
export const PULSE_MS = 400;
/** Minimum auto-play wait after the step settles, so the why text and code can be read. */
export const MIN_HOLD_MS = 2500;
export const MAX_HOLD_MS = 10_000;

export type StepTiming = {
  cameraEndMs: number;
  enterEndMs: number;
  packetStartsMs: number[];
  packetsStartMs: number;
  packetsEndMs: number;
  pulseEndMs: number;
  settleAtMs: number;
  holdMs: number;
  totalMs: number;
};

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

/**
 * How long the player waits after the pulse before auto-advancing, in 1x ms.
 * Longer text and extra visual/code detail earn more reading time.
 */
export function computeHoldMs(step: SceneStep): number {
  const words = countWords(
    [
      step.title,
      step.narration,
      step.why,
      step.visual?.title ?? "",
      step.visual?.note ?? "",
    ].join(" "),
  );
  const raw =
    1600 +
    words * 65 +
    (step.visual ? 800 : 0) +
    (step.code ? 700 : 0);
  const rounded = Math.round(raw / 100) * 100;
  return Math.min(MAX_HOLD_MS, Math.max(MIN_HOLD_MS, rounded));
}

export function buildTimeline(scene: Scene): StepTiming[] {
  return scene.steps.map((step) => {
    const packets = getStepPackets(step);
    const packetStartsMs = packets.map(
      (_, index) => ENTER_END_MS + index * PACKET_TRAVEL_MS,
    );
    const packetsEndMs = ENTER_END_MS + packets.length * PACKET_TRAVEL_MS;
    const pulseEndMs = packetsEndMs + PULSE_MS;
    const settleAtMs = pulseEndMs;
    const holdMs = computeHoldMs(step);

    return {
      cameraEndMs: CAMERA_END_MS,
      enterEndMs: ENTER_END_MS,
      packetStartsMs,
      packetsStartMs: ENTER_END_MS,
      packetsEndMs,
      pulseEndMs,
      settleAtMs,
      holdMs,
      totalMs: settleAtMs + holdMs,
    };
  });
}
