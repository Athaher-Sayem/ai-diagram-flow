/* eslint-disable react-hooks/refs, react-hooks/set-state-in-effect -- React Flow owns an imperative viewport; these effects sync pan/zoom state with it. */
"use client";

import {
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type EdgeTypes,
  type NodeTypes,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { AnimatePresence, motion } from "motion/react";
import { Check, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePrefersReducedMotion } from "@/lib/client/usePrefersReducedMotion";
import {
  easeOutCubic,
  fitBoundsToViewport,
  getStepCameraBounds,
  interpolateViewport,
  type Viewport,
} from "@/lib/player/camera";
import { clamp, computePlayerView, type NodeStatus, type PlayerView } from "@/lib/player/engine";
import type { PositionedScene } from "@/lib/scene/layout";
import { SceneFlowEdge, type SceneEdgeFlow } from "./SceneFlowEdge";
import { SceneNodeCard, type SceneNodeFlow } from "./SceneNodeCard";
import { StageViewportControls } from "./StageViewportControls";
import { VisualBlockView } from "./VisualBlockView";
import { usePlayerApi, usePlayerStore } from "./PlayerProvider";
import { NODE_KIND_META } from "./nodeIcons";

const NODE_TYPES = { sceneNode: SceneNodeCard } as unknown as NodeTypes;
const EDGE_TYPES = { sceneEdge: SceneFlowEdge } as unknown as EdgeTypes;
const MIN_STAGE_ZOOM = 0.4;
const MAX_STAGE_ZOOM = 2.2;

const STATUS_COPY: Record<NodeStatus, string> = {
  hidden: "Not on stage yet",
  entering: "Just arriving on stage",
  waiting: "Waiting for a later step",
  active: "Active in this step",
  done: "Already played its part",
  failed: "Failed in this step",
};

function roundViewport(viewport: Viewport): Viewport {
  return {
    x: Math.round(viewport.x * 100) / 100,
    y: Math.round(viewport.y * 100) / 100,
    zoom: Math.round(viewport.zoom * 1000) / 1000,
  };
}

/**
 * React Flow forwards the d3-zoom event. User gestures carry a DOM
 * `sourceEvent`; programmatic camera animations (desired step viewports,
 * Recenter) have `sourceEvent: null` and must not switch to free view.
 */
function isUserMoveEvent(event: unknown): boolean {
  if (!event || typeof event !== "object") return false;
  if (event instanceof Event) return true;
  return Boolean((event as { sourceEvent?: unknown }).sourceEvent);
}

function StageTitleOverlay({
  scene,
  visible,
  reducedMotion,
}: {
  scene: PositionedScene["scene"];
  visible: boolean;
  reducedMotion: boolean;
}) {
  return (
    <AnimatePresence>
      {visible ? (
        <motion.div
          className="stage-title-overlay"
          initial={reducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.35, ease: "easeOut" }}
        >
          <div className="stage-title-inner">
            <p className="eyebrow">Now playing · {scene.template}</p>
            <h1 className="stage-title-heading">{scene.title}</h1>
            <p className="stage-title-meta">
              {scene.steps.length} steps <span aria-hidden="true">·</span> {scene.nodes.length}{" "}
              blocks <span aria-hidden="true">·</span> {scene.steps[0]?.title ?? "Step 1"} first
            </p>
            <div className="stage-title-beam" aria-hidden="true" />
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

function RecapOverlay({
  scene,
  reducedMotion,
}: {
  scene: PositionedScene["scene"];
  reducedMotion: boolean;
}) {
  const api = usePlayerApi();
  const firstStep = scene.steps[0];
  const lastStep = scene.steps[scene.steps.length - 1];

  return (
    <motion.div
      className="recap-overlay"
      initial={reducedMotion ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: reducedMotion ? 0 : 0.35, ease: "easeOut" }}
      role="status"
      aria-label="Scene recap"
    >
      <div className="state-inner">
        <div className="state-icon is-success" aria-hidden="true">
          <Check size={25} />
        </div>
        <p className="eyebrow">Curtain call</p>
        <h2 className="state-title" style={{ marginTop: 8 }}>
          That&apos;s the whole trip.
        </h2>
        <p className="state-text">
          You followed {scene.steps.length} steps of “{scene.title}” — from “
          {firstStep?.title}” to “{lastStep?.title}.” Replay the scene, or read the full written
          answer below.
        </p>
        <div className="state-actions">
          <button type="button" className="btn btn-primary" onClick={() => api.getState().restart()}>
            Replay scene
          </button>
          <a className="btn btn-outline" href="#written-answer">
            Read the written answer
          </a>
        </div>
      </div>
    </motion.div>
  );
}

function NodePopover({
  nodeId,
  view,
  positioned,
}: {
  nodeId: string;
  view: PlayerView;
  positioned: PositionedScene;
}) {
  const api = usePlayerApi();
  const node = positioned.nodes.find((item) => item.id === nodeId);
  const visual = view.nodes[nodeId];
  if (!node || !visual || !visual.visible) return null;

  const { label: kindLabel } = NODE_KIND_META[node.kind];
  return (
    <motion.aside
      className="node-popover"
      role="dialog"
      aria-modal="false"
      aria-labelledby="node-popover-title"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18 }}
    >
      <div className="node-popover-head">
        <p className="eyebrow">Paused on a block</p>
        <button
          type="button"
          className="icon-btn node-popover-close"
          aria-label="Close block explanation and keep paused"
          onClick={() => api.getState().clearSelectedNode()}
        >
          <X size={15} aria-hidden="true" />
        </button>
      </div>
      <h3 id="node-popover-title" className="node-popover-title">
        {node.label}
      </h3>
      <div className="node-popover-meta">
        <span className="template-chip">{kindLabel}</span>
        <span className={`node-status-chip is-${visual.status}`}>{STATUS_COPY[visual.status]}</span>
      </div>
      <p className="node-popover-role">{node.role}</p>
      <p className="node-popover-hint">
        Playback is paused so you can look closer. Press Play to continue from here.
      </p>
    </motion.aside>
  );
}

function StageFlowInner({
  positioned,
  caption,
  mode,
  visualOverlay,
  viewportControls,
}: StageCanvasProps & { positioned: PositionedScene }) {
  const api = usePlayerApi();
  const scene = positioned.scene;
  const state = usePlayerStore((store) => store.state);
  const timings = usePlayerStore((store) => store.timings);
  const recenterSignal = usePlayerStore((store) => store.recenterSignal);
  const view = useMemo(() => computePlayerView(state, scene, timings), [state, scene, timings]);
  const reactFlow = useReactFlow();
  const reducedMotion = usePrefersReducedMotion();
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [freeView, setFreeView] = useState(false);
  const [zoomPercent, setZoomPercent] = useState(70);
  const [needsExploreToggle, setNeedsExploreToggle] = useState(false);
  const [exploreMode, setExploreMode] = useState(false);

  useEffect(() => {
    const pointerCoarse = window.matchMedia("(pointer: coarse)").matches;
    const narrow = window.matchMedia("(max-width: 1023px)").matches;
    const hasTouch = (navigator.maxTouchPoints ?? 0) > 0;
    setNeedsExploreToggle(pointerCoarse || (narrow && hasTouch));
  }, []);

  const allowGestures = mode === "theater" || !needsExploreToggle || exploreMode;
  const allowGesturesRef = useRef(allowGestures);
  allowGesturesRef.current = allowGestures;

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      const width = Math.round(rect.width);
      const height = Math.round(rect.height);
      setSize((previous) =>
        previous.width === width && previous.height === height ? previous : { width, height },
      );
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const onSelect = useCallback(
    (nodeId: string) => {
      api.getState().selectNode(nodeId);
    },
    [api],
  );

  const step = view.currentStep;
  const isNarrow = size.width > 0 && size.width < 720;
  const visualInset = isNarrow ? 160 : 252;

  const camera = useMemo(() => {
    if (size.width < 2 || size.height < 2) return null;
    const overview = roundViewport(
      fitBoundsToViewport(positioned.bounds, size, {
        padding: isNarrow ? 24 : 40,
        minZoom: 0.3,
        maxZoom: isNarrow ? 0.85 : 0.95,
      }),
    );
    const stepViewports = scene.steps.map((stepItem, index) => {
      const bounds = getStepCameraBounds(positioned, index) ?? positioned.bounds;
      return roundViewport(
        fitBoundsToViewport(bounds, size, {
          padding: isNarrow ? 22 : 36,
          // Read-along renders figure blocks inline, so the stage doesn't need
          // to reserve space for the overlay visual.
          bottomInset: visualOverlay && stepItem.visual ? visualInset : 0,
          minZoom: 0.3,
          maxZoom: 1.08,
        }),
      );
    });
    return { overview, stepViewports };
  }, [positioned, scene, size, isNarrow, visualInset, visualOverlay]);

  const desiredViewport = useMemo(() => {
    if (!camera) return null;
    if (view.finished) return camera.overview;
    if (view.showTitle || view.cursor < 0) return camera.overview;
    const to = camera.stepViewports[view.cursor] ?? camera.overview;
    const from =
      view.cursor === 0 ? camera.overview : (camera.stepViewports[view.cursor - 1] ?? camera.overview);
    // Reduced motion: cut straight to the active area instead of panning/zooming.
    const progress = reducedMotion ? 1 : easeOutCubic(view.cameraProgress);
    return roundViewport(interpolateViewport(from, to, progress));
  }, [camera, view.finished, view.showTitle, view.cursor, view.cameraProgress, reducedMotion]);

  useEffect(() => {
    if (!desiredViewport || freeView) return;
    void reactFlow.setViewport(desiredViewport, { duration: 0 });
    setZoomPercent(Math.round(desiredViewport.zoom * 100));
  }, [desiredViewport, reactFlow, freeView]);

  // Starting playback or finishing re-engages the follow camera.
  useEffect(() => {
    if (state.status === "playing") setFreeView(false);
  }, [state.status]);

  const recenter = useCallback(() => {
    setFreeView(false);
    if (!desiredViewport) return;
    void reactFlow.setViewport(desiredViewport, {
      duration: reducedMotion ? 0 : 220,
    });
    setZoomPercent(Math.round(desiredViewport.zoom * 100));
  }, [desiredViewport, reactFlow, reducedMotion]);

  // Lesson shortcut "R" bumps the store's recenterSignal.
  const lastRecenterSignal = useRef(recenterSignal);
  useEffect(() => {
    if (recenterSignal === lastRecenterSignal.current) return;
    lastRecenterSignal.current = recenterSignal;
    recenter();
  }, [recenterSignal, recenter]);

  const zoomBy = useCallback(
    (factor: number) => {
      const current = reactFlow.getViewport().zoom;
      const next = clamp(current * factor, MIN_STAGE_ZOOM, MAX_STAGE_ZOOM);
      setFreeView(true);
      void reactFlow.zoomTo(next, { duration: 0 });
      setZoomPercent(Math.round(next * 100));
    },
    [reactFlow],
  );

  // Ctrl/Cmd + wheel (and pinch on trackpads) zooms the diagram; plain wheel
  // keeps scrolling the page. Requires a non-passive listener to preventDefault.
  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    function handleWheel(event: WheelEvent) {
      if (!(event.ctrlKey || event.metaKey)) return;
      if (!allowGesturesRef.current) return;
      event.preventDefault();
      const current = reactFlow.getViewport().zoom;
      const next = clamp(
        current * Math.exp(-event.deltaY * 0.002),
        MIN_STAGE_ZOOM,
        MAX_STAGE_ZOOM,
      );
      setFreeView(true);
      void reactFlow.zoomTo(next, { duration: 0 });
      setZoomPercent(Math.round(next * 100));
    }
    element.addEventListener("wheel", handleWheel, { passive: false });
    return () => element.removeEventListener("wheel", handleWheel);
  }, [reactFlow]);

  const interactive = !view.finished && !view.showTitle;

  const flowNodes = useMemo<SceneNodeFlow[]>(() => {
    const items: SceneNodeFlow[] = [];
    for (const node of positioned.nodes) {
      const visual = view.nodes[node.id];
      if (!visual?.visible) continue;
      const displayVisual = reducedMotion
        ? {
            ...visual,
            opacity: visual.status === "entering" ? 1 : visual.opacity,
            scale: 1,
            pulse: null,
          }
        : visual;
      items.push({
        id: node.id,
        type: "sceneNode",
        position: node.position,
        width: node.width,
        height: node.height,
        style: { width: node.width, height: node.height },
        draggable: false,
        selectable: false,
        connectable: false,
        focusable: false,
        zIndex: visual.failed ? 24 : visual.status === "active" ? 20 : visual.status === "entering" ? 12 : 2,
        data: { sceneNode: node, visual: displayVisual, onSelect, interactive, reducedMotion },
      });
    }
    return items;
  }, [positioned.nodes, view.nodes, onSelect, interactive, reducedMotion]);

  const flowEdges = useMemo<SceneEdgeFlow[]>(() => {
    const items: SceneEdgeFlow[] = [];
    for (const edge of positioned.edges) {
      const visual = view.edges[edge.id];
      if (!visual?.visible || visual.status === "hidden") continue;
      const displayVisual = reducedMotion ? { ...visual, drawProgress: 1 } : visual;
      const zIndex =
        visual.status === "active"
          ? 34
          : visual.status === "failed"
            ? 30
            : visual.status === "entering"
              ? 14
              : 4;
      items.push({
        id: edge.id,
        source: edge.from,
        target: edge.to,
        type: "sceneEdge",
        data: { edge, visual: displayVisual, reducedMotion },
        selectable: false,
        focusable: false,
        zIndex,
      });
    }
    return items.sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
  }, [positioned.edges, view.edges, reducedMotion]);

  const currentTiming = view.cursor >= 0 ? timings[view.cursor] : undefined;
  const visualBlock = step?.visual;
  const visualProgress =
    visualBlock && currentTiming && !view.finished && view.settled
      ? clamp((view.elapsedMs - currentTiming.settleAtMs) / 250, 0, 1)
      : 0;

  return (
    <div
      ref={containerRef}
      className={`stage-flow-wrap ${exploreMode ? "stage-explore-on" : ""} ${freeView ? "is-free-view" : ""}`}
      data-phase={view.phase}
      data-step={view.stepNumber}
      data-finished={view.finished ? "true" : "false"}
      data-reduced-motion={reducedMotion ? "true" : "false"}
      data-free-view={freeView ? "true" : "false"}
      data-zoom={zoomPercent}
      data-needs-explore={needsExploreToggle ? "true" : "false"}
      data-testid="stage-flow"
    >
      <ReactFlow
        nodes={flowNodes}
        edges={flowEdges}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
        defaultViewport={{ x: 0, y: 0, zoom: 0.7 }}
        minZoom={MIN_STAGE_ZOOM}
        maxZoom={MAX_STAGE_ZOOM}
        fitView={false}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        elementsSelectable={false}
        panOnDrag={allowGestures}
        panOnScroll={false}
        zoomOnScroll={false}
        zoomOnPinch={allowGestures}
        zoomOnDoubleClick={false}
        selectionOnDrag={false}
        preventScrolling={false}
        disableKeyboardA11y
        onMoveStart={(event) => {
          if (isUserMoveEvent(event)) setFreeView(true);
        }}
        onMove={(_event, viewport) => {
          setZoomPercent(Math.round(viewport.zoom * 100));
        }}
        onMoveEnd={(_event, viewport) => {
          // User drags already enter free view in onMoveStart. React Flow also
          // delivers a deferred move-end after the gesture, which must not undo
          // a Recenter that started in between.
          setZoomPercent(Math.round(viewport.zoom * 100));
        }}
        proOptions={{ hideAttribution: false }}
      />

      <StageTitleOverlay scene={scene} visible={view.showTitle} reducedMotion={reducedMotion} />

      <AnimatePresence>
        {view.finished ? <RecapOverlay scene={scene} reducedMotion={reducedMotion} /> : null}
      </AnimatePresence>

      {visualOverlay && visualBlock && visualProgress > 0 ? (
        <div
          className="stage-visual-overlay"
          style={{
            opacity: visualProgress,
            transform: `translateY(${(1 - visualProgress) * 10}px)`,
          }}
          data-testid="stage-visual"
        >
          <VisualBlockView block={visualBlock} settledSeconds={view.settledSeconds} />
        </div>
      ) : null}

      {caption ? (
        <div className="stage-caption" data-testid="stage-caption">
          {caption}
        </div>
      ) : null}

      {viewportControls ? (
        <StageViewportControls
          zoomPercent={zoomPercent}
          freeView={freeView}
          needsExploreToggle={needsExploreToggle}
          exploreMode={exploreMode}
          onZoomIn={() => zoomBy(1.2)}
          onZoomOut={() => zoomBy(1 / 1.2)}
          onRecenter={recenter}
          onToggleExplore={() => setExploreMode((value) => !value)}
        />
      ) : null}

      <AnimatePresence>
        {state.selectedNodeId && !view.finished ? (
          <NodePopover
            key={state.selectedNodeId}
            nodeId={state.selectedNodeId}
            view={view}
            positioned={positioned}
          />
        ) : null}
      </AnimatePresence>
    </div>
  );
}

export type StageCanvasProps = {
  positioned: PositionedScene;
  /** Compact step caption shown on the stage (read-along mode). */
  caption?: string;
  /** Theater mode always allows pan/zoom gestures; read-along uses the touch explore toggle. */
  mode?: "read-along" | "theater";
  /** Set false in read-along so rich visual blocks render as inline figures instead. */
  visualOverlay?: boolean;
  /** Set false to hide the pan/zoom controls (not used on lesson pages). */
  viewportControls?: boolean;
};

export function StageCanvas({
  positioned,
  caption,
  mode = "read-along",
  visualOverlay = true,
  viewportControls = true,
}: StageCanvasProps) {
  return (
    <ReactFlowProvider>
      <StageFlowInner
        positioned={positioned}
        caption={caption}
        mode={mode}
        visualOverlay={visualOverlay}
        viewportControls={viewportControls}
      />
    </ReactFlowProvider>
  );
}

/** Exported for focused unit tests of the status wording. */
export function describeNodeStatus(status: NodeStatus): string {
  return STATUS_COPY[status];
}

/** Re-export to keep the stage's visual type tied to the player view. */
export type { PlayerView };
