import type { PositionedScene } from "@/lib/scene/layout";
import type { LessonPlan } from "./plan";

export type AnswerSection = {
  id: string;
  heading: string;
  /** Sanitized markdown body. */
  body: string;
  stepIds: string[];
};

export type LessonTurn = {
  id: string;
  /** null for the initial explanation; the user's question for follow-up turns. */
  question: string | null;
  sections: AnswerSection[];
  followUps: string[];
  createdAt?: string;
};

export type ClientLesson = {
  id: string;
  topic: string;
  /** Full material pasted by the user, kept server-side for follow-ups. */
  material?: string | null;
  positioned: PositionedScene;
  turns: LessonTurn[];
  plan?: LessonPlan | null;
  isExample?: boolean;
  shareId?: string | null;
  cached?: boolean;
  saved?: boolean;
};

export type ExampleLesson = {
  exampleId: "redis" | "websocket" | "ai-model";
  lesson: ClientLesson;
};
