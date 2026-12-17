import type { PositionedScene } from "@/lib/scene/layout";
import type { Scene } from "@/lib/scene/schema";
import type { AnswerSection, LessonTurn } from "@/lib/lessons/types";
import {
  buildLegacyLessonPlan,
  type LessonCheckpoint,
  type LessonPlan,
} from "./plan";

export type ChapterView = {
  id: string;
  index: number;
  heading: string;
  takeaway: string | null;
  checkpoint: LessonCheckpoint | null;
  stepIds: string[];
  anchorStepIndex: number | null;
  section: AnswerSection | null;
  turnIndex: number | null;
  addedByTurn: boolean;
};

export type FollowUpSectionView = {
  section: AnswerSection;
  chapterId: string | null;
  stepIndex: number | null;
};

export type FollowUpView = {
  turnIndex: number;
  turnId: string;
  question: string;
  sections: FollowUpSectionView[];
  chapterIdsAdded: string[];
};

export type LessonViewModel = {
  chapters: ChapterView[];
  followUps: FollowUpView[];
  stepIndexOf: (stepId: string) => number | null;
  chapterForId: (id: string) => ChapterView | null;
};

export type LessonViewInput = {
  positioned?: Pick<PositionedScene, "scene"> | null;
  plan?: LessonPlan | null;
  turns: LessonTurn[];
};

function sceneOf(positioned: Pick<PositionedScene, "scene"> | null | undefined): Scene | null {
  return positioned?.scene ?? null;
}

/**
 * Builds the chapter/follow-up view model used by the read-along lesson page.
 * Works for saved lessons, examples, shared lessons, and in-progress streaming
 * states (where positioned or sections may still be missing).
 */
export function buildLessonView(input: LessonViewInput): LessonViewModel {
  const scene = sceneOf(input.positioned);
  const plan =
    input.plan ??
    (scene ? buildLegacyLessonPlan({ scene, turns: input.turns }) : null);
  const sceneSteps = scene?.steps ?? [];

  const stepIndexOf = (stepId: string): number | null => {
    const index = sceneSteps.findIndex((step) => step.id === stepId);
    return index === -1 ? null : index;
  };

  const firstStepIndex = (stepIds: string[]): number | null => {
    for (const stepId of stepIds) {
      const index = stepIndexOf(stepId);
      if (index !== null) return index;
    }
    return null;
  };

  const initialTurnIndex = input.turns.findIndex((turn) => turn.question === null);
  const initialTurn = initialTurnIndex >= 0 ? input.turns[initialTurnIndex] : null;
  const usedInitialSections = new Set<string>();

  const chapters: ChapterView[] = (plan?.chapters ?? []).map((chapter, chapterIndex) => {
    let section: AnswerSection | null = null;
    if (initialTurn) {
      const exact = initialTurn.sections.find((item) => item.id === chapter.id) ?? null;
      if (exact) {
        section = exact;
      } else {
        section =
          initialTurn.sections.find(
            (item) =>
              !usedInitialSections.has(item.id) &&
              item.stepIds.some((stepId) => chapter.stepIds.includes(stepId)),
          ) ?? null;
      }
      if (section) usedInitialSections.add(section.id);
    }
    return {
      id: chapter.id,
      index: chapterIndex + 1,
      heading: chapter.heading,
      takeaway: chapter.takeaway,
      checkpoint: chapter.checkpoint,
      stepIds: [...chapter.stepIds],
      anchorStepIndex: firstStepIndex(chapter.stepIds),
      section,
      turnIndex: section ? initialTurnIndex : null,
      addedByTurn: false,
    };
  });

  const chapterById = new Map<string, ChapterView>(chapters.map((chapter) => [chapter.id, chapter]));

  const followUps: FollowUpView[] = [];
  input.turns.forEach((turn, turnIndex) => {
    if (turn.question === null) return;
    const chapterIdsAdded: string[] = [];
    const sections: FollowUpSectionView[] = turn.sections.map((section) => {
      const chapter = chapterById.get(section.id) ?? null;
      let chapterId: string | null = chapter?.id ?? null;
      let stepIndex = firstStepIndex(section.stepIds.length > 0 ? section.stepIds : chapter?.stepIds ?? []);

      if (chapter && chapter.section === null) {
        // This section belongs to a chapter appended by a follow-up.
        chapter.section = section;
        chapter.turnIndex = turnIndex;
        chapter.addedByTurn = true;
        if (chapter.anchorStepIndex === null) chapter.anchorStepIndex = stepIndex;
        chapterIdsAdded.push(chapter.id);
        chapterId = chapter.id;
        if (stepIndex === null) stepIndex = chapter.anchorStepIndex;
      } else if (chapter && stepIndex === null) {
        stepIndex = chapter.anchorStepIndex;
      }

      return { section, chapterId, stepIndex };
    });

    followUps.push({
      turnIndex,
      turnId: turn.id,
      question: turn.question,
      sections,
      chapterIdsAdded,
    });
  });

  return {
    chapters,
    followUps,
    stepIndexOf,
    chapterForId: (id: string) => chapterById.get(id) ?? null,
  };
}

/** Finds the first step index covered by any block mapped to the given chapter. */
export function chapterStepIndexForBlock(
  view: LessonViewModel,
  block: { chapterId: string | null; stepIds: string[] | null },
): number | null {
  if (block.stepIds) {
    for (const stepId of block.stepIds) {
      const index = view.stepIndexOf(stepId);
      if (index !== null) return index;
    }
  }
  if (block.chapterId) {
    return view.chapterForId(block.chapterId)?.anchorStepIndex ?? null;
  }
  return null;
}
