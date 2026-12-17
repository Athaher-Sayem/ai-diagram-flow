import type { LessonPlan } from "@/lib/lessons/plan";
import type { Scene } from "@/lib/scene/schema";

const MAX_NODE_LABEL_CHARS = 24;
const MIN_CODE_SOURCE_CHARS = 12;

/**
 * Deterministic craft checks used to decide whether a valid scene gets one
 * self-review polish pass. Returns actionable issue strings (empty = clean).
 */
export function assessSceneCraft(scene: Scene, _plan: LessonPlan): string[] {
  void _plan;
  const issues: string[] = [];

  const nodeLabels = new Map<string, string>();
  for (const node of scene.nodes) {
    const key = node.label.trim().toLowerCase();
    if (nodeLabels.has(key)) {
      issues.push(
        `Duplicate node labels: "${node.label}" is used by more than one block; make each node label unique.`,
      );
    } else {
      nodeLabels.set(key, node.id);
    }
    if (node.label.trim().length > MAX_NODE_LABEL_CHARS) {
      issues.push(
        `Node label "${node.label}" is too long; shorten node labels to at most ${MAX_NODE_LABEL_CHARS} characters.`,
      );
    }
  }

  const stepTitles = new Map<string, string>();
  for (const step of scene.steps) {
    const key = step.title.trim().toLowerCase();
    if (stepTitles.has(key)) {
      issues.push(
        `Duplicate step titles: "${step.title}" appears more than once; give each step a distinct title.`,
      );
    } else {
      stepTitles.set(key, step.id);
    }
  }

  for (const step of scene.steps) {
    if (step.code && step.code.source.trim().length < MIN_CODE_SOURCE_CHARS) {
      issues.push(
        `Step "${step.id}" code snippet is too short to explain anything; write a concrete, accurate snippet.`,
      );
    }
  }

  const edgeLabels = new Map<string, string>();
  for (const edge of scene.edges) {
    const label = edge.label?.trim().toLowerCase();
    if (!label) continue;
    if (edgeLabels.has(label)) {
      issues.push(
        `Edge labels repeat ("${edge.label}"); make each edge label distinct so arrows are easy to tell apart.`,
      );
    } else {
      edgeLabels.set(label, edge.id);
    }
  }

  if (scene.steps.length > 1) {
    const firstSet = new Set(scene.steps[0].activeNodes);
    const allSame = scene.steps.every(
      (step) =>
        step.activeNodes.length === firstSet.size &&
        step.activeNodes.every((nodeId) => firstSet.has(nodeId)),
    );
    const hasFailureSignals = scene.steps.some(
      (step) => (step.failedNodes?.length ?? 0) > 0 || (step.failedEdges?.length ?? 0) > 0,
    );
    if (allSame && !hasFailureSignals) {
      issues.push(
        "Every step activates the same blocks; vary activeNodes so the stage shows movement.",
      );
    }
  }

  return issues;
}
