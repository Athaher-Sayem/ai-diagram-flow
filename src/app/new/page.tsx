import type { Metadata } from "next";
import { Suspense } from "react";
import { NewLessonPage } from "@/components/lesson/NewLessonClient";

export const metadata: Metadata = {
  title: "New lesson",
  description: "Type a topic or paste study material and build a visual lesson plan first.",
};

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function firstParam(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

export default async function NewLessonRoute({ searchParams }: PageProps) {
  const params = await searchParams;
  // Server props stay fixed for this mount, so the post-save
  // history.replaceState to /lessons/:id cannot re-render the new-lesson
  // prompt with empty search params.
  return (
    <Suspense
      fallback={
        <main id="main-content" className="site-shell app-main" role="status">
          <p className="eyebrow">Preparing your lesson…</p>
        </main>
      }
    >
      <NewLessonPage
        topic={firstParam(params.topic) ?? ""}
        template={firstParam(params.template)}
      />
    </Suspense>
  );
}
