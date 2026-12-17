import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SharedLessonClient } from "@/components/lesson/SharedLessonClient";
import { buildLegacyLessonPlan } from "@/lib/lessons/plan";
import { getLessonRepository } from "@/lib/lessons/store";

export const dynamic = "force-dynamic";

type PageProps = { params: Promise<{ shareId: string }> };

const SHARE_ID_PATTERN = /^[A-Za-z0-9_-]{6,32}$/;

async function loadSharedLesson(shareId: string) {
  if (!SHARE_ID_PATTERN.test(shareId)) return null;
  try {
    return await getLessonRepository().findByShareId(shareId);
  } catch (error) {
    console.error(
      "[share] could not load shared lesson:",
      error instanceof Error ? error.name : "unknown",
    );
    return null;
  }
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { shareId } = await params;
  const stored = await loadSharedLesson(shareId);
  if (!stored) return { title: "Shared lesson not found" };
  return {
    title: `${stored.scene.title}`,
    description: `A shared theater-mode visual lesson: ${stored.topic}`,
  };
}

export default async function SharedLessonPage({ params }: PageProps) {
  const { shareId } = await params;
  const stored = await loadSharedLesson(shareId);
  if (!stored) notFound();

  const plan =
    stored.plan ?? buildLegacyLessonPlan({ scene: stored.scene, turns: stored.turns });

  return (
    <SharedLessonClient
      lesson={{
        id: stored.id,
        topic: stored.topic,
        positioned: stored.positioned,
        turns: stored.turns,
        plan,
        isExample: false,
        saved: true,
        shareId: stored.shareId ?? shareId,
      }}
    />
  );
}
