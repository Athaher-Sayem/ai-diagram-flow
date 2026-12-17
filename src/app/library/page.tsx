import type { Metadata } from "next";
import { LessonColophon } from "@/components/LessonColophon";
import { LibraryView } from "@/components/library/LibraryView";
import { SiteHeader } from "@/components/layout/SiteHeader";

export const metadata: Metadata = {
  title: "Library",
  description: "Reopen saved visual lessons, share read-only links and clean up your library.",
};

export default function LibraryPage() {
  return (
    <div className="phase-one-app daylight-app">
      <SiteHeader active="library" />
      <main id="main-content" className="site-shell app-main">
        <LibraryView />
      </main>
      <LessonColophon />
    </div>
  );
}
