import { describe, expect, it } from "vitest";
import {
  CAMERA_END_MS,
  ENTER_END_MS,
  MIN_HOLD_MS,
  PACKET_TRAVEL_MS,
  buildTimeline,
  computeHoldMs,
} from "@/lib/player/timeline";
import { makeValidScene } from "../fixtures/scenes";

describe("step timeline", () => {
  it("follows the camera → enter → packets → pulse → hold structure", () => {
    const scene = makeValidScene();
    const timings = buildTimeline(scene);

    expect(timings).toHaveLength(scene.steps.length);
    expect(CAMERA_END_MS).toBe(400);
    expect(ENTER_END_MS).toBe(800);
    expect(PACKET_TRAVEL_MS).toBe(1200);

    // Step 1 has two packets, played one after another starting at 0.8s.
    const twoPackets = timings[0];
    expect(twoPackets.cameraEndMs).toBe(400);
    expect(twoPackets.enterEndMs).toBe(800);
    expect(twoPackets.packetStartsMs).toEqual([800, 2000]);
    expect(twoPackets.packetsEndMs).toBe(3200);
    expect(twoPackets.pulseEndMs).toBe(3600);
    expect(twoPackets.settleAtMs).toBe(3600);
    expect(twoPackets.holdMs).toBeGreaterThanOrEqual(MIN_HOLD_MS);
    expect(twoPackets.totalMs).toBe(twoPackets.settleAtMs + twoPackets.holdMs);

    // Step 3 has one error packet.
    expect(timings[2].packetStartsMs).toEqual([800]);
    expect(timings[2].packetsEndMs).toBe(2000);
    expect(timings[2].settleAtMs).toBe(2400);
  });

  it("gives steps without packets an enter + settle window and the minimum hold", () => {
    const scene = makeValidScene();
    scene.steps[3].packets = [];
    const timings = buildTimeline(scene);
    expect(timings[3].packetStartsMs).toEqual([]);
    expect(timings[3].packetsEndMs).toBe(800);
    expect(timings[3].settleAtMs).toBe(1200);
    expect(timings[3].holdMs).toBeGreaterThanOrEqual(MIN_HOLD_MS);
  });

  it("waits longer for longer text, with sensible lower and upper bounds", () => {
    const scene = makeValidScene();
    const shortStep = scene.steps[3];
    const longStep = {
      ...shortStep,
      narration: "This is a much longer narration that keeps explaining detail after detail. ".repeat(4),
      why: "And the why keeps going too, adding context for a reader who is new to the topic. ".repeat(3),
    };

    const shortHold = computeHoldMs(shortStep);
    const longHold = computeHoldMs(longStep);
    expect(shortHold).toBeGreaterThanOrEqual(2500);
    expect(longHold).toBeGreaterThan(shortHold);
    expect(longHold).toBeLessThanOrEqual(10_000);
  });

  it("scales narration with keyboard speed in the engine, not in the timeline itself", () => {
    const scene = makeValidScene();
    const timings = buildTimeline(scene);
    expect(timings[0].totalMs).toBeGreaterThan(timings[2].totalMs);
  });
});
