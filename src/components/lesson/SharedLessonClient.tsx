"use client";

import type { ClientLesson } from "@/lib/lessons/types";
import { SavedLessonClient } from "./SavedLessonClient";

/** Public read-only view for /s/[shareId]. */
export function SharedLessonClient({ lesson }: { lesson: ClientLesson }) {
  return <SavedLessonClient initialLesson={lesson} pathMode="shared" readOnly />;
}
