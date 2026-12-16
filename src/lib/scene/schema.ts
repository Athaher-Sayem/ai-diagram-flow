import { z } from "zod";

export const TEMPLATES = ["architecture", "sequence", "pipeline", "loop", "tree"] as const;
export const NODE_KINDS = [
  "client",
  "server",
  "middleware",
  "database",
  "cache",
  "queue",
  "service",
  "process",
  "data",
  "model",
] as const;
export const PACKET_TYPES = ["request", "response", "success", "error"] as const;

export type Template = (typeof TEMPLATES)[number];
export type NodeKind = (typeof NODE_KINDS)[number];
export type PacketType = (typeof PACKET_TYPES)[number];

const idPattern = /^[a-z][a-z0-9-]{0,31}$/;
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const languagePattern = /^[a-zA-Z0-9+#._-]{1,24}$/;

const idSchema = z
  .string()
  .trim()
  .regex(
    idPattern,
    "Use lowercase letters, numbers and hyphens, starting with a letter (max 32 characters).",
  );

const answerSectionSchema = z
  .string()
  .trim()
  .max(48, "Answer section ids can be at most 48 characters.")
  .regex(slugPattern, "Use a lowercase slug such as cache-miss.");

export const packetSchema = z
  .object({
    edge: idSchema,
    label: z.string().trim().min(1, "Packet label is required.").max(28, "Packet labels can be at most 28 characters."),
    type: z.enum(PACKET_TYPES),
  })
  .strict();
export type Packet = z.infer<typeof packetSchema>;

export const nodeSchema = z
  .object({
    id: idSchema,
    kind: z.enum(NODE_KINDS),
    label: z.string().trim().min(1, "Node label is required.").max(34, "Node labels can be at most 34 characters."),
    role: z
      .string()
      .trim()
      .min(1, "Node role is required.")
      .max(76, "Node roles can be at most 76 characters."),
  })
  .strict();
export type SceneNode = z.infer<typeof nodeSchema>;

export const edgeSchema = z
  .object({
    id: idSchema,
    from: idSchema,
    to: idSchema,
    label: z.string().trim().min(1).max(28, "Edge labels can be at most 28 characters.").optional(),
  })
  .strict();
export type SceneEdge = z.infer<typeof edgeSchema>;

const visualTitle = z.string().trim().min(1, "Visual title is required.").max(70);
const visualNote = z.string().trim().min(1).max(150).optional();
const shortLabel = z.string().trim().min(1).max(34);
const finiteNumber = z.number().refine(Number.isFinite, "Must be a finite number.");

const kvEntrySchema = z
  .object({
    key: z.string().trim().min(1).max(60),
    value: z.string().trim().min(1).max(90),
    ttlSeconds: z.number().int().min(0).max(86_400).optional(),
    status: z.enum(["hit", "miss", "stored", "error"]).optional(),
  })
  .strict();

const headersRowSchema = z
  .object({
    name: z.string().trim().min(1).max(40),
    value: z.string().trim().min(1).max(120),
  })
  .strict();

const tokenSchema = z
  .object({
    text: z.string().trim().min(1).max(24),
    id: z.number().int().min(0).max(9_999_999).optional(),
    kind: z.enum(["input", "output", "special", "chosen"]).optional(),
  })
  .strict();

const vectorRowSchema = z
  .object({
    label: shortLabel,
    values: z.array(finiteNumber.min(-1000).max(1000)).min(1).max(12),
  })
  .strict();

const probabilityItemSchema = z
  .object({
    label: shortLabel,
    value: z.number().min(0).max(1),
    chosen: z.boolean().optional(),
  })
  .strict();

const lineSeriesSchema = z
  .object({
    label: shortLabel,
    points: z
      .array(z.object({ x: finiteNumber, y: finiteNumber }).strict())
      .min(2, "A line series needs at least 2 points.")
      .max(20),
  })
  .strict();

const comparisonRowSchema = z
  .object({
    label: shortLabel,
    cells: z.array(z.string().trim().min(1).max(70)).min(1).max(5),
  })
  .strict();

export const visualBlockSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("kv"),
      title: visualTitle,
      entries: z.array(kvEntrySchema).max(8),
      note: visualNote,
    })
    .strict(),
  z
    .object({
      type: z.literal("headers"),
      title: visualTitle,
      startLine: z.string().trim().min(1).max(110).optional(),
      rows: z.array(headersRowSchema).min(1).max(8),
      note: visualNote,
    })
    .strict(),
  z
    .object({
      type: z.literal("tokens"),
      title: visualTitle,
      tokens: z.array(tokenSchema).min(1).max(16),
      note: visualNote,
    })
    .strict(),
  z
    .object({
      type: z.literal("vectors"),
      title: visualTitle,
      rows: z.array(vectorRowSchema).min(1).max(6),
      note: visualNote,
    })
    .strict(),
  z
    .object({
      type: z.literal("heatmap"),
      title: visualTitle,
      rowLabels: z.array(z.string().trim().min(1).max(20)).min(1).max(5),
      colLabels: z.array(z.string().trim().min(1).max(20)).min(1).max(5),
      values: z.array(z.array(z.number().min(0).max(1)).min(1).max(5)).min(1).max(5),
      note: visualNote,
    })
    .strict(),
  z
    .object({
      type: z.literal("probabilities"),
      title: visualTitle,
      items: z.array(probabilityItemSchema).min(1).max(8),
      note: visualNote,
    })
    .strict(),
  z
    .object({
      type: z.literal("line"),
      title: visualTitle,
      series: z.array(lineSeriesSchema).min(1).max(4),
      xLabel: shortLabel.optional(),
      yLabel: shortLabel.optional(),
      note: visualNote,
    })
    .strict(),
  z
    .object({
      type: z.literal("comparison"),
      title: visualTitle,
      columns: z.array(shortLabel).min(2).max(4),
      rows: z.array(comparisonRowSchema).min(1).max(8),
      note: visualNote,
    })
    .strict(),
]);
export type VisualBlock = z.infer<typeof visualBlockSchema>;

export const codeSchema = z
  .object({
    file: z.string().trim().min(1).max(80),
    language: z
      .string()
      .trim()
      .regex(languagePattern, "Use a short language label such as js or python."),
    source: z
      .string()
      .min(1, "Code source is required.")
      .max(4000, "Code source can be at most 4000 characters.")
      .refine((value) => value.trim().length > 0, "Code source cannot be blank."),
    highlight: z
      .array(z.number().int().min(1, "Highlight lines must be greater than or equal to 1.").max(500))
      .max(60)
      .default([]),
  })
  .strict();
export type CodeBlock = z.infer<typeof codeSchema>;

export const stepSchema = z
  .object({
    id: idSchema,
    title: z.string().trim().min(1, "Step title is required.").max(64),
    narration: z.string().trim().min(1, "Step narration is required.").max(260),
    why: z.string().trim().min(1, "Step why is required.").max(240),
    activeNodes: z.array(idSchema).min(1).max(9),
    packet: packetSchema.optional(),
    packets: z.array(packetSchema).max(4, "A step can have at most 4 packets.").optional(),
    failedNodes: z.array(idSchema).max(4).optional(),
    failedEdges: z.array(idSchema).max(4).optional(),
    visual: visualBlockSchema.optional(),
    code: codeSchema.optional(),
    answerSection: answerSectionSchema.optional(),
  })
  .strict()
  .superRefine((step, ctx) => {
    if (step.packet && step.packets) {
      ctx.addIssue({
        code: "custom",
        path: ["packets"],
        message: "Use either packet or packets, not both.",
      });
    }
  });
export type SceneStep = z.infer<typeof stepSchema>;

export const sceneSchema = z
  .object({
    title: z.string().trim().min(1, "Scene title is required.").max(100),
    template: z.enum(TEMPLATES),
    nodes: z.array(nodeSchema).min(2, "A scene needs at least 2 nodes.").max(9, "A scene can have at most 9 nodes."),
    edges: z.array(edgeSchema).min(1, "A scene needs at least 1 edge.").max(16, "A scene can have at most 16 edges."),
    steps: z
      .array(stepSchema)
      .min(6, "A scene needs at least 6 steps.")
      .max(14, "A scene can have at most 14 steps."),
  })
  .strict();
export type Scene = z.infer<typeof sceneSchema>;

export function getStepPackets(step: SceneStep): Packet[] {
  if (step.packets) return step.packets;
  if (step.packet) return [step.packet];
  return [];
}

/** True when the step declares a failure (explicitly or through an error packet). */
export function stepHasFailure(step: SceneStep): boolean {
  return Boolean(
    step.failedNodes?.length ||
      step.failedEdges?.length ||
      getStepPackets(step).some((packet) => packet.type === "error"),
  );
}
