import type { AnswerPlanSection } from "@/lib/lessons/events";
import type { AnswerSection, LessonTurn } from "@/lib/lessons/types";

export function createPendingTurn(
  turnId: string,
  question: string | null,
  plan: AnswerPlanSection[],
): LessonTurn {
  return {
    id: turnId,
    question,
    followUps: [],
    sections: plan.map((section) => ({
      id: section.id,
      heading: section.heading,
      stepIds: section.stepIds,
      body: "",
    })),
  };
}

/** Replaces (or appends at) turnIndex with an empty streaming turn. */
export function startPendingTurn(
  turns: LessonTurn[],
  turnIndex: number,
  plan: AnswerPlanSection[],
  question: string | null,
  turnId: string,
): LessonTurn[] {
  const next = turns.slice();
  next[turnIndex] = createPendingTurn(turnId, question, plan);
  return next;
}

/** Appends streamed Markdown to one section of one turn without mutating inputs. */
export function appendTurnDelta(
  turns: LessonTurn[],
  turnIndex: number,
  sectionId: string,
  delta: string,
): LessonTurn[] {
  const turn = turns[turnIndex];
  if (!turn || !delta) return turns;

  let changed = false;
  const sections = turn.sections.map((section) => {
    if (section.id !== sectionId) return section;
    changed = true;
    return { ...section, body: section.body + delta };
  });
  if (!changed) return turns;

  const next = turns.slice();
  next[turnIndex] = { ...turn, sections };
  return next;
}

/** Replaces the pending turn with the server's final sections and follow-ups. */
export function completeTurn(
  turns: LessonTurn[],
  turnIndex: number,
  sections: AnswerSection[],
  followUps: string[],
): LessonTurn[] {
  const existing = turns[turnIndex];
  const next = turns.slice();
  next[turnIndex] = {
    id: existing?.id ?? `turn-${turnIndex}`,
    question: existing?.question ?? null,
    sections,
    followUps,
    ...(existing?.createdAt ? { createdAt: existing.createdAt } : {}),
  };
  return next;
}

/** Removes a placeholder turn if a follow-up fails before completing. */
export function removeIncompleteTurn(turns: LessonTurn[], turnIndex: number): LessonTurn[] {
  if (turnIndex !== turns.length - 1 || turnIndex < 0) return turns;
  return turns.filter((_, index) => index !== turnIndex);
}
