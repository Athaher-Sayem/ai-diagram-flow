"use client";

import { LessonColophon } from "@/components/LessonColophon";
import { SiteHeader } from "@/components/layout/SiteHeader";
import type { ClientLesson } from "@/lib/lessons/types";
import { LessonView } from "./LessonView";
import { useLessonSession, type LessonSessionPathMode } from "./useLessonSession";

/** Saved, example and shared-read-only lesson pages share this client shell. */
export function SavedLessonClient({
  initialLesson,
  pathMode,
  readOnly = false,
}: {
  initialLesson: ClientLesson;
  pathMode: Exclude<LessonSessionPathMode, "creating">;
  readOnly?: boolean;
}) {
  const session = useLessonSession({
    initialLesson,
    pathMode,
    readOnly,
    onPathChange: (path) => {
      window.history.replaceState(null, "", path);
    },
  });

  const viewMode = readOnly ? "shared" : pathMode === "example" ? "example" : "saved";

  return (
    <div className="phase-one-app daylight-app">
      <SiteHeader />
      <main id="main-content" className="site-shell app-main">
        <LessonView
          sessionKey={initialLesson.id}
          session={session}
          mode={viewMode}
          readOnly={readOnly}
        />
      </main>
      <LessonColophon />
    </div>
  );
}
