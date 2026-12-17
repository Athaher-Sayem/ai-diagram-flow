import type { PositionedScene } from "@/lib/scene/layout";
import type { Scene } from "@/lib/scene/schema";
import type { LessonPlan } from "./plan";
import type { AnswerSection } from "./types";

export type LessonProgressStage =
  | "planning"
  | "building"
  | "checking"
  | "laying-out"
  | "answering";

export type AnswerPlanSection = {
  id: string;
  heading: string;
  stepIds: string[];
};

export type LessonEventMap = {
  meta: { lessonId: string; cached: boolean };
  progress: {
    stage: LessonProgressStage;
    message: string;
    attempt?: number;
  };
  "plan-ready": { plan: LessonPlan };
  "scene-ready": {
    lessonId: string;
    scene: Scene;
    positioned: PositionedScene;
  };
  "diagram-error": { message: string };
  "answer-plan": {
    turnIndex: number;
    sections: AnswerPlanSection[];
  };
  "answer-delta": {
    turnIndex: number;
    sectionId: string;
    delta: string;
  };
  "answer-done": {
    turnIndex: number;
    followUps: string[];
    sections: AnswerSection[];
  };
  error: {
    scope: "generation" | "answer";
    message: string;
    code?: string;
    retryable?: boolean;
  };
  done: {
    lessonId: string;
    saved: boolean;
    cached?: boolean;
    diagramFailed?: boolean;
  };
};

export type LessonEventName = keyof LessonEventMap;

export type LessonEvent = {
  [K in LessonEventName]: { event: K; data: LessonEventMap[K] };
}[LessonEventName];

const KNOWN_EVENTS = new Set<string>([
  "meta",
  "progress",
  "plan-ready",
  "scene-ready",
  "diagram-error",
  "answer-plan",
  "answer-delta",
  "answer-done",
  "error",
  "done",
] satisfies LessonEventName[]);

/** Turns an SSE frame into a typed event, or null for malformed/unknown frames. */
export function toLessonEvent(event: string, data: string): LessonEvent | null {
  if (!KNOWN_EVENTS.has(event)) return null;
  try {
    const parsed = JSON.parse(data) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    return { event, data: parsed } as LessonEvent;
  } catch {
    return null;
  }
}
