import {
  getStepPackets,
  type PacketType,
  type Scene,
  type SceneEdge,
  type SceneStep,
} from "@/lib/scene/schema";
import {
  CAMERA_END_MS,
  ENTER_END_MS,
  PACKET_TRAVEL_MS,
  PULSE_MS,
  TITLE_DURATION_MS,
  type StepTiming,
} from "./timeline";

export const SPEEDS = [0.5, 1, 1.5, 2] as const;
export type PlayerSpeed = (typeof SPEEDS)[number];
export type PlayerStatus = "playing" | "paused";

export type PlayerState = {
  lessonKey: string;
  /** -1 is the title shot; 0..n-1 are steps. The recap keeps cursor on the last step. */
  cursor: number;
  /** Timeline position inside the current title shot or step, in 1x ms. */
  elapsedMs: number;
  status: PlayerStatus;
  speed: PlayerSpeed;
  finished: boolean;
  selectedNodeId: string | null;
};

export type CreateInitialStateOptions = {
  autoPlay?: boolean;
  speed?: PlayerSpeed;
};

export function createInitialState(
  lessonKey: string,
  options: CreateInitialStateOptions = {},
): PlayerState {
  return {
    lessonKey,
    cursor: -1,
    elapsedMs: 0,
    status: options.autoPlay === false ? "paused" : "playing",
    speed: options.speed ?? 1,
    finished: false,
    selectedNodeId: null,
  };
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Advances the clock by real milliseconds. Speed scales timeline time, so
 * pausing and changing speed never change where an animation is.
 */
export function advance(
  state: PlayerState,
  timings: StepTiming[],
  deltaMs: number,
): PlayerState {
  if (
    state.status !== "playing" ||
    state.finished ||
    deltaMs <= 0 ||
    timings.length === 0
  ) {
    return state;
  }

  let cursor = state.cursor;
  let elapsed = state.elapsedMs + deltaMs * state.speed;

  if (cursor < -1 || cursor >= timings.length) {
    cursor = cursor >= timings.length ? timings.length - 1 : -1;
  }

  if (cursor === -1) {
    if (elapsed < TITLE_DURATION_MS) {
      return { ...state, elapsedMs: elapsed };
    }
    elapsed -= TITLE_DURATION_MS;
    cursor = 0;
    if (elapsed === 0) {
      return { ...state, cursor: 0, elapsedMs: 0 };
    }
  }

  while (cursor >= 0) {
    const timing = timings[cursor];
    if (elapsed < timing.totalMs) {
      return { ...state, cursor, elapsedMs: elapsed };
    }

    elapsed -= timing.totalMs;

    if (cursor >= timings.length - 1) {
      return {
        ...state,
        cursor: timings.length - 1,
        elapsedMs: timing.totalMs,
        status: "paused",
        finished: true,
        selectedNodeId: null,
      };
    }

    cursor += 1;
  }

  return { ...state, cursor, elapsedMs: elapsed };
}

export function restart(state: PlayerState): PlayerState {
  return {
    ...state,
    cursor: -1,
    elapsedMs: 0,
    status: "playing",
    finished: false,
    selectedNodeId: null,
  };
}

export function togglePlay(state: PlayerState, timings?: StepTiming[]): PlayerState {
  void timings;
  if (state.finished) return restart(state);
  if (state.status === "playing") {
    return { ...state, status: "paused" };
  }
  return { ...state, status: "playing", selectedNodeId: null };
}

export function nextStep(state: PlayerState, timings: StepTiming[]): PlayerState {
  const total = timings.length;
  if (!total || state.finished) return state;

  const playing = state.status === "playing";

  if (state.cursor < 0) {
    return {
      ...state,
      cursor: 0,
      elapsedMs: playing ? 0 : timings[0].totalMs,
      finished: false,
      selectedNodeId: null,
    };
  }

  if (state.cursor >= total - 1) {
    const last = total - 1;
    return {
      ...state,
      cursor: last,
      elapsedMs: timings[last].totalMs,
      status: "paused",
      finished: true,
      selectedNodeId: null,
    };
  }

  const target = state.cursor + 1;
  return {
    ...state,
    cursor: target,
    elapsedMs: playing ? 0 : timings[target].totalMs,
    finished: false,
    selectedNodeId: null,
  };
}

export function prevStep(state: PlayerState, timings: StepTiming[]): PlayerState {
  const total = timings.length;
  if (!total || state.cursor < 0) return state;

  if (state.finished) {
    return {
      ...state,
      cursor: total - 1,
      elapsedMs: timings[total - 1].totalMs,
      status: "paused",
      finished: false,
      selectedNodeId: null,
    };
  }

  if (state.cursor === 0) {
    return {
      ...state,
      cursor: -1,
      elapsedMs: 0,
      finished: false,
      selectedNodeId: null,
    };
  }

  const target = state.cursor - 1;
  const playing = state.status === "playing";
  return {
    ...state,
    cursor: target,
    elapsedMs: playing ? 0 : timings[target].totalMs,
    finished: false,
    selectedNodeId: null,
  };
}

export function scrubToStep(
  state: PlayerState,
  timings: StepTiming[],
  stepIndex: number,
): PlayerState {
  const total = timings.length;
  if (!total) return state;
  const target = clamp(Math.round(stepIndex), 0, total - 1);
  return {
    ...state,
    cursor: target,
    elapsedMs: timings[target].totalMs,
    status: "paused",
    finished: false,
    selectedNodeId: null,
  };
}

export function setSpeed(state: PlayerState, speed: PlayerSpeed): PlayerState {
  if (!SPEEDS.includes(speed)) return state;
  return { ...state, speed };
}

export function selectNode(state: PlayerState, nodeId: string): PlayerState {
  return { ...state, selectedNodeId: nodeId, status: "paused" };
}

export function clearSelectedNode(state: PlayerState): PlayerState {
  return state.selectedNodeId === null ? state : { ...state, selectedNodeId: null };
}

/* -------------------------------------------------------------------------- */
/* View selectors                                                             */
/* -------------------------------------------------------------------------- */

export type NodeStatus = "hidden" | "entering" | "waiting" | "active" | "done" | "failed";
export type EdgeStatus = "hidden" | "entering" | "waiting" | "active" | "done" | "failed";
export type PlayerPhase = "title" | "camera" | "enter" | "packet" | "pulse" | "hold" | "recap";

export type NodeVisual = {
  status: NodeStatus;
  visible: boolean;
  opacity: number;
  scale: number;
  /** 0..1 during the 0.4s pulse after this node receives a packet, else null. */
  pulse: number | null;
  failed: boolean;
};

export type ActivePacket = {
  index: number;
  edgeId: string;
  label: string;
  type: PacketType;
  /** 0..1 along the edge. */
  progress: number;
};

export type EdgeVisual = {
  status: EdgeStatus;
  visible: boolean;
  drawProgress: number;
  failed: boolean;
  failureLabel: string | null;
  activePacket: ActivePacket | null;
};

export type PlayerView = {
  cursor: number;
  finished: boolean;
  showTitle: boolean;
  currentStep: SceneStep | null;
  /** 1-based step number, or 0 during the title shot. */
  stepNumber: number;
  totalSteps: number;
  elapsedMs: number;
  phase: PlayerPhase;
  settled: boolean;
  settledSeconds: number;
  /** Linear 0..1 progress of the 0.4s camera move; the stage applies easing. */
  cameraProgress: number;
  /** Linear 0..1 progress of the 0.4s enter/draw window. */
  enterProgress: number;
  nodes: Record<string, NodeVisual>;
  edges: Record<string, EdgeVisual>;
  activePacket: ActivePacket | null;
};

const HIDDEN_NODE: NodeVisual = {
  status: "hidden",
  visible: false,
  opacity: 0,
  scale: 0.9,
  pulse: null,
  failed: false,
};

const HIDDEN_EDGE: EdgeVisual = {
  status: "hidden",
  visible: false,
  drawProgress: 0,
  failed: false,
  failureLabel: null,
  activePacket: null,
};

type FailureInfo = {
  failedNodes: Set<string>;
  failedEdges: Set<string>;
  failureLabelByEdge: Map<string, string>;
  errorArrivalMs: number | null;
};

function collectFailures(
  step: SceneStep,
  edgeById: Map<string, SceneEdge>,
): FailureInfo {
  const failedNodes = new Set<string>(step.failedNodes ?? []);
  const failedEdges = new Set<string>(step.failedEdges ?? []);
  const failureLabelByEdge = new Map<string, string>();
  const hasExplicitFailedNodes = step.failedNodes !== undefined;
  const packets = getStepPackets(step);
  let errorArrivalMs: number | null = null;

  packets.forEach((packet, index) => {
    if (packet.type !== "error") return;
    failedEdges.add(packet.edge);
    failureLabelByEdge.set(packet.edge, packet.label);
    const edge = edgeById.get(packet.edge);
    if (!hasExplicitFailedNodes && edge) failedNodes.add(edge.from);
    const arrival = ENTER_END_MS + (index + 1) * PACKET_TRAVEL_MS;
    errorArrivalMs = errorArrivalMs === null ? arrival : Math.min(errorArrivalMs, arrival);
  });

  for (const edgeId of step.failedEdges ?? []) {
    if (failureLabelByEdge.has(edgeId)) continue;
    const edge = edgeById.get(edgeId);
    failureLabelByEdge.set(edgeId, edge?.label ? `${edge.label} failed` : "Failed");
  }

  return { failedNodes, failedEdges, failureLabelByEdge, errorArrivalMs };
}

function hiddenNodes(scene: Scene): Record<string, NodeVisual> {
  const nodes: Record<string, NodeVisual> = {};
  for (const node of scene.nodes) nodes[node.id] = HIDDEN_NODE;
  return nodes;
}

function hiddenEdges(scene: Scene): Record<string, EdgeVisual> {
  const edges: Record<string, EdgeVisual> = {};
  for (const edge of scene.edges) edges[edge.id] = HIDDEN_EDGE;
  return edges;
}

/**
 * Works out the entire screen from the step number and elapsed time alone.
 * Jumping, stepping back, scrubbing and pausing therefore always agree.
 */
export function computePlayerView(
  state: PlayerState,
  scene: Scene,
  timings: StepTiming[],
): PlayerView {
  const totalSteps = scene.steps.length;
  const edgeById = new Map(scene.edges.map((edge) => [edge.id, edge]));

  const firstReveal = new Map<string, number>();
  for (const node of scene.nodes) firstReveal.set(node.id, Number.POSITIVE_INFINITY);
  scene.steps.forEach((step, index) => {
    for (const nodeId of step.activeNodes) {
      const current = firstReveal.get(nodeId) ?? Number.POSITIVE_INFINITY;
      if (index < current) firstReveal.set(nodeId, index);
    }
  });

  // Recap: everything lit, with any failure declared by the final step still visible.
  if (state.finished || state.cursor >= totalSteps) {
    const cursor = Math.max(0, totalSteps - 1);
    const lastStep = scene.steps[cursor];
    const lastTiming = timings[cursor];
    const failure = collectFailures(lastStep, edgeById);
    const nodes: Record<string, NodeVisual> = {};
    for (const node of scene.nodes) {
      const failed = failure.failedNodes.has(node.id);
      nodes[node.id] = {
        status: failed ? "failed" : "done",
        visible: true,
        opacity: failed ? 1 : 0.7,
        scale: 1,
        pulse: null,
        failed,
      };
    }
    const edges: Record<string, EdgeVisual> = {};
    for (const edge of scene.edges) {
      const failed = failure.failedEdges.has(edge.id);
      edges[edge.id] = {
        status: failed ? "failed" : "done",
        visible: true,
        drawProgress: 1,
        failed,
        failureLabel: failed ? (failure.failureLabelByEdge.get(edge.id) ?? "Failed") : null,
        activePacket: null,
      };
    }
    return {
      cursor,
      finished: true,
      showTitle: false,
      currentStep: lastStep,
      stepNumber: totalSteps,
      totalSteps,
      elapsedMs: lastTiming?.totalMs ?? state.elapsedMs,
      phase: "recap",
      settled: true,
      settledSeconds: 0,
      cameraProgress: 1,
      enterProgress: 1,
      nodes,
      edges,
      activePacket: null,
    };
  }

  // Title shot.
  if (state.cursor < 0 || timings.length === 0 || totalSteps === 0) {
    return {
      cursor: -1,
      finished: false,
      showTitle: true,
      currentStep: null,
      stepNumber: 0,
      totalSteps,
      elapsedMs: state.elapsedMs,
      phase: "title",
      settled: false,
      settledSeconds: 0,
      cameraProgress: 1,
      enterProgress: 0,
      nodes: hiddenNodes(scene),
      edges: hiddenEdges(scene),
      activePacket: null,
    };
  }

  const cursor = Math.min(state.cursor, totalSteps - 1);
  const step = scene.steps[cursor];
  const timing = timings[cursor];
  const t = clamp(state.elapsedMs, 0, timing.totalMs);
  const activeSet = new Set(step.activeNodes);
  const packets = getStepPackets(step);
  const failure = collectFailures(step, edgeById);
  const hasFailure = failure.failedEdges.size > 0 || failure.failedNodes.size > 0;
  const failureAtMs = failure.errorArrivalMs ?? timing.packetsEndMs;
  const failureActive = hasFailure && t >= failureAtMs;

  let phase: PlayerPhase;
  if (t < CAMERA_END_MS) phase = "camera";
  else if (t < ENTER_END_MS) phase = "enter";
  else if (t < timing.packetsEndMs) phase = "packet";
  else if (t < timing.pulseEndMs) phase = "pulse";
  else phase = "hold";

  const cameraProgress = clamp(t / CAMERA_END_MS, 0, 1);
  const enterProgress = clamp(
    (t - CAMERA_END_MS) / (ENTER_END_MS - CAMERA_END_MS),
    0,
    1,
  );

  // A packet is "active" during its 1.2s travel window. At its arrival instant it
  // is done and its receiver begins pulsing.
  let activePacket: ActivePacket | null = null;
  for (let index = 0; index < packets.length; index += 1) {
    const start = ENTER_END_MS + index * PACKET_TRAVEL_MS;
    const arrival = start + PACKET_TRAVEL_MS;
    if (t >= start && t < arrival) {
      const packet = packets[index];
      activePacket = {
        index,
        edgeId: packet.edge,
        label: packet.label,
        type: packet.type,
        progress: (t - start) / PACKET_TRAVEL_MS,
      };
    }
  }

  const nodePulses = new Map<string, number>();
  for (let index = 0; index < packets.length; index += 1) {
    const arrival = ENTER_END_MS + (index + 1) * PACKET_TRAVEL_MS;
    if (t >= arrival && t < arrival + PULSE_MS) {
      const edge = edgeById.get(packets[index].edge);
      if (edge) nodePulses.set(edge.to, (t - arrival) / PULSE_MS);
    }
  }

  const usedLaterNodes = new Set<string>();
  const usedLaterEdges = new Set<string>();
  for (let index = cursor + 1; index < totalSteps; index += 1) {
    const future = scene.steps[index];
    for (const nodeId of future.activeNodes) usedLaterNodes.add(nodeId);
    for (const packet of getStepPackets(future)) usedLaterEdges.add(packet.edge);
  }

  const nodes: Record<string, NodeVisual> = {};
  for (const node of scene.nodes) {
    const first = firstReveal.get(node.id) ?? Number.POSITIVE_INFINITY;
    if (first > cursor) {
      nodes[node.id] = HIDDEN_NODE;
      continue;
    }

    const isNew = first === cursor;
    if (isNew && t < CAMERA_END_MS) {
      nodes[node.id] = HIDDEN_NODE;
      continue;
    }
    if (isNew && t < ENTER_END_MS) {
      const progress = clamp(
        (t - CAMERA_END_MS) / (ENTER_END_MS - CAMERA_END_MS),
        0,
        1,
      );
      nodes[node.id] = {
        status: "entering",
        visible: true,
        opacity: progress,
        scale: 0.9 + 0.1 * progress,
        pulse: null,
        failed: false,
      };
      continue;
    }

    if (failureActive && failure.failedNodes.has(node.id)) {
      nodes[node.id] = {
        status: "failed",
        visible: true,
        opacity: 1,
        scale: 1,
        pulse: null,
        failed: true,
      };
      continue;
    }

    let status: NodeStatus;
    let opacity: number;
    if (activeSet.has(node.id)) {
      status = "active";
      opacity = 1;
    } else if (usedLaterNodes.has(node.id)) {
      status = "waiting";
      opacity = 0.35;
    } else {
      status = "done";
      opacity = 0.7;
    }

    nodes[node.id] = {
      status,
      visible: true,
      opacity,
      scale: 1,
      pulse: nodePulses.has(node.id) ? nodePulses.get(node.id)! : null,
      failed: false,
    };
  }

  const edges: Record<string, EdgeVisual> = {};
  for (const edge of scene.edges) {
    const fromFirst = firstReveal.get(edge.from) ?? Number.POSITIVE_INFINITY;
    const toFirst = firstReveal.get(edge.to) ?? Number.POSITIVE_INFINITY;
    const firstVisible = Math.max(fromFirst, toFirst);

    if (!Number.isFinite(firstVisible) || firstVisible > cursor) {
      edges[edge.id] = HIDDEN_EDGE;
      continue;
    }

    const isNew = firstVisible === cursor;
    if (isNew && t < CAMERA_END_MS) {
      edges[edge.id] = HIDDEN_EDGE;
      continue;
    }
    if (isNew && t < ENTER_END_MS) {
      edges[edge.id] = {
        status: "entering",
        visible: true,
        drawProgress: enterProgress,
        failed: false,
        failureLabel: null,
        activePacket: null,
      };
      continue;
    }

    if (failureActive && failure.failedEdges.has(edge.id)) {
      edges[edge.id] = {
        status: "failed",
        visible: true,
        drawProgress: 1,
        failed: true,
        failureLabel: failure.failureLabelByEdge.get(edge.id) ?? "Failed",
        activePacket: null,
      };
      continue;
    }

    if (activePacket && activePacket.edgeId === edge.id) {
      edges[edge.id] = {
        status: "active",
        visible: true,
        drawProgress: 1,
        failed: false,
        failureLabel: null,
        activePacket,
      };
      continue;
    }

    const waiting = usedLaterEdges.has(edge.id);
    edges[edge.id] = {
      status: waiting ? "waiting" : "done",
      visible: true,
      drawProgress: 1,
      failed: false,
      failureLabel: null,
      activePacket: null,
    };
  }

  return {
    cursor,
    finished: false,
    showTitle: false,
    currentStep: step,
    stepNumber: cursor + 1,
    totalSteps,
    elapsedMs: t,
    phase,
    settled: t >= timing.settleAtMs,
    settledSeconds: t >= timing.settleAtMs ? (t - timing.settleAtMs) / 1000 : 0,
    cameraProgress,
    enterProgress,
    nodes,
    edges,
    activePacket,
  };
}
