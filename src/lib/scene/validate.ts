import type { ZodError } from "zod";
import {
  getStepPackets,
  sceneSchema,
  type CodeBlock,
  type Scene,
  type SceneEdge,
  type SceneStep,
} from "./schema";

const MAX_REPORTED_ERRORS = 24;

export type SceneValidationResult =
  | { success: true; scene: Scene }
  | { success: false; errors: string[] };

function formatIssuePath(path: PropertyKey[]): string {
  if (path.length === 0) return "scene";
  return path
    .map((part) => (typeof part === "number" ? `[${part}]` : String(part)))
    .join(".")
    .replace(/\.\[/g, "[");
}

export function formatZodErrors(error: ZodError): string[] {
  return error.issues.slice(0, MAX_REPORTED_ERRORS).map((issue) => {
    const path = formatIssuePath(issue.path);
    return `${path}: ${issue.message}`;
  });
}

function validateCode(step: SceneStep, code: CodeBlock, issues: string[]): void {
  const lineCount = code.source.split(/\r?\n/).length;
  for (const line of code.highlight) {
    if (line > lineCount) {
      issues.push(
        `Step "${step.id}" code highlight line ${line} is outside source (${lineCount} lines).`,
      );
    }
  }
}

function validateVisual(step: SceneStep, issues: string[]): void {
  const visual = step.visual;
  if (!visual) return;

  if (visual.type === "heatmap") {
    if (visual.values.length !== visual.rowLabels.length) {
      issues.push(
        `Step "${step.id}" heatmap needs ${visual.rowLabels.length} rows of values; received ${visual.values.length}.`,
      );
    }
    visual.values.forEach((row, rowIndex) => {
      if (row.length !== visual.colLabels.length) {
        issues.push(
          `Step "${step.id}" heatmap row ${rowIndex + 1} needs ${visual.colLabels.length} columns; received ${row.length}.`,
        );
      }
    });
  }

  if (visual.type === "comparison") {
    visual.rows.forEach((row) => {
      if (row.cells.length !== visual.columns.length) {
        issues.push(
          `Step "${step.id}" comparison row "${row.label}" needs ${visual.columns.length} cells; received ${row.cells.length}.`,
        );
      }
    });
  }
}

/**
 * Checks meaning and references that a shape-only schema cannot know about.
 * The same function runs after an AI response and before saving a lesson.
 */
export function validateSceneSemantics(scene: Scene): string[] {
  const issues: string[] = [];

  const nodeIds = new Set<string>();
  for (const node of scene.nodes) {
    if (nodeIds.has(node.id)) issues.push(`Duplicate node id "${node.id}".`);
    nodeIds.add(node.id);
  }

  const edgeIds = new Set<string>();
  const edgesById = new Map<string, SceneEdge>();
  for (const edge of scene.edges) {
    if (edgeIds.has(edge.id)) issues.push(`Duplicate edge id "${edge.id}".`);
    edgeIds.add(edge.id);
    edgesById.set(edge.id, edge);

    if (!nodeIds.has(edge.from)) {
      issues.push(`Edge "${edge.id}" has unknown source node "${edge.from}".`);
    }
    if (!nodeIds.has(edge.to)) {
      issues.push(`Edge "${edge.id}" has unknown target node "${edge.to}".`);
    }
    if (edge.from === edge.to) {
      issues.push(`Edge "${edge.id}" must not point to itself.`);
    }
  }

  const stepIds = new Set<string>();
  const activeEver = new Set<string>();

  for (const step of scene.steps) {
    if (stepIds.has(step.id)) issues.push(`Duplicate step id "${step.id}".`);
    stepIds.add(step.id);

    const activeSet = new Set<string>();
    for (const nodeId of step.activeNodes) {
      if (!nodeIds.has(nodeId)) {
        issues.push(`Step "${step.id}" has unknown active node "${nodeId}".`);
      }
      if (activeSet.has(nodeId)) {
        issues.push(`Step "${step.id}" has duplicate active node "${nodeId}".`);
      }
      activeSet.add(nodeId);
      activeEver.add(nodeId);
    }

    for (const nodeId of step.failedNodes ?? []) {
      if (!nodeIds.has(nodeId)) {
        issues.push(`Step "${step.id}" references unknown failed node "${nodeId}".`);
      } else if (!activeSet.has(nodeId)) {
        issues.push(`Step "${step.id}" failed node "${nodeId}" must be active in step "${step.id}".`);
      }
    }

    for (const edgeId of step.failedEdges ?? []) {
      if (!edgeIds.has(edgeId)) {
        issues.push(`Step "${step.id}" references unknown failed edge "${edgeId}".`);
      }
    }

    const packets = getStepPackets(step);
    packets.forEach((packet, packetIndex) => {
      const edge = edgesById.get(packet.edge);
      if (!edge) {
        issues.push(
          `Step "${step.id}" packet ${packetIndex + 1} uses unknown packet edge "${packet.edge}".`,
        );
        return;
      }
      if (!activeSet.has(edge.from) || !activeSet.has(edge.to)) {
        issues.push(
          `Step "${step.id}" packet ${packetIndex + 1}: packet edge "${edge.id}" needs both "${edge.from}" and "${edge.to}" active in this step.`,
        );
      }
    });

    if (step.code) validateCode(step, step.code, issues);
    validateVisual(step, issues);
  }

  for (const node of scene.nodes) {
    if (!activeEver.has(node.id)) {
      issues.push(
        `Node "${node.id}" never appears in activeNodes; every node must be used in at least one step.`,
      );
    }
  }

  return issues;
}

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return Object.fromEntries(entries.map(([key, item]) => [key, stableValue(item)]));
  }
  return value;
}

function sameContent(a: unknown, b: unknown): boolean {
  return JSON.stringify(stableValue(a)) === JSON.stringify(stableValue(b));
}

/** Key-order-independent comparison for scenes. */
export function sameSceneContent(a: Scene, b: Scene): boolean {
  return sameContent(a, b);
}

/** Checks that `items` appear as an ordered subsequence of `superItems` under the same ids. */
function checkPreservedSubsequence(
  label: string,
  baseItems: Array<{ id: string }>,
  revisedItems: Array<{ id: string }>,
  issues: string[],
): void {
  let searchFrom = 0;
  for (const baseItem of baseItems) {
    const foundIndex = revisedItems.findIndex(
      (item, index) => index >= searchFrom && item.id === baseItem.id,
    );
    if (foundIndex === -1) {
      issues.push(`Revision must keep existing ${label} "${baseItem.id}" in its original order.`);
      continue;
    }
    searchFrom = foundIndex + 1;
  }
}

/**
 * Follow-up scenes may add steps, nodes and edges, but every existing item
 * must stay exactly as it was (and in the same relative order). This keeps
 * earlier written-answer links and the story's meaning intact.
 */
export function validateSceneContinuity(base: Scene, revised: Scene): string[] {
  const issues: string[] = [];

  checkPreservedSubsequence("node", base.nodes, revised.nodes, issues);
  checkPreservedSubsequence("edge", base.edges, revised.edges, issues);
  checkPreservedSubsequence("step", base.steps, revised.steps, issues);

  const revisedNodes = new Map(revised.nodes.map((node) => [node.id, node]));
  for (const node of base.nodes) {
    const next = revisedNodes.get(node.id);
    if (next && !sameContent(node, next)) {
      issues.push(`Revision must not change existing node "${node.id}".`);
    }
  }

  const revisedEdges = new Map(revised.edges.map((edge) => [edge.id, edge]));
  for (const edge of base.edges) {
    const next = revisedEdges.get(edge.id);
    if (next && !sameContent(edge, next)) {
      issues.push(`Revision must not change existing edge "${edge.id}".`);
    }
  }

  const revisedSteps = new Map(revised.steps.map((step) => [step.id, step]));
  for (const step of base.steps) {
    const next = revisedSteps.get(step.id);
    if (next && !sameContent(step, next)) {
      issues.push(`Revision must not change existing step "${step.id}".`);
    }
  }

  return issues;
}

export function validateScene(input: unknown): SceneValidationResult {
  const parsed = sceneSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, errors: formatZodErrors(parsed.error) };
  }

  const semanticErrors = validateSceneSemantics(parsed.data);
  if (semanticErrors.length > 0) {
    return {
      success: false,
      errors: semanticErrors.slice(0, MAX_REPORTED_ERRORS),
    };
  }

  return { success: true, scene: parsed.data };
}

/**
 * Parses JSON text from a model response. It accepts a single fenced JSON
 * block, but rejects prose wrapped around the object so validation errors
 * stay clear.
 */
export function parseSceneJson(
  text: string,
): { success: true; value: unknown } | { success: false; error: string } {
  const trimmed = text.trim();
  if (!trimmed) return { success: false, error: "The model returned an empty response." };

  let candidate = trimmed;
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  if (fenced) {
    candidate = fenced[1].trim();
  }

  if (!candidate.startsWith("{") || !candidate.endsWith("}")) {
    return {
      success: false,
      error: "Response must be one JSON object with no prose or markdown around it.",
    };
  }

  try {
    return { success: true, value: JSON.parse(candidate) };
  } catch (error) {
    return {
      success: false,
      error: `Response was not valid JSON: ${error instanceof Error ? error.message : "parse error"}`,
    };
  }
}
