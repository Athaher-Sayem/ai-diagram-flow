import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SavedLessonClient } from "@/components/lesson/SavedLessonClient";
import { buildLegacyLessonPlan } from "@/lib/lessons/plan";
import { getLessonRepository, type StoredLesson } from "@/lib/lessons/store";
import type { ClientLesson } from "@/lib/lessons/types";
import { isUuid } from "@/lib/lessons/visitor";

export const dynamic = "force-dynamic";

type PageProps = { params: Promise<{ id: string }> };

async function loadLesson(id: string): Promise<StoredLesson | null> {
  if (!isUuid(id)) return null;
  try {
    return await getLessonRepository().get(id);
  } catch (error) {
    console.error(
      "[lessons] could not load lesson page:",
      error instanceof Error ? error.name : "unknown",
    );
    return null;
  }
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const stored = await loadLesson(id);
  if (!stored) return { title: "Lesson not found" };
  return {
    title: stored.scene.title,
    description: `A visual theater-mode lesson: ${stored.topic}`,
  };
}

export default async function SavedLessonPage({ params }: PageProps) {
  const { id } = await params;
  const stored = await loadLesson(id);
  if (!stored) notFound();

  const plan =
    stored.plan ?? buildLegacyLessonPlan({ scene: stored.scene, turns: stored.turns });
  const lesson: ClientLesson = {
    id: stored.id,
    topic: stored.topic,
    positioned: stored.positioned,
    turns: stored.turns,
    plan,
    isExample: false,
    saved: true,
    shareId: stored.shareId ?? null,
  };

  return <SavedLessonClient initialLesson={lesson} pathMode="saved" />;
}
