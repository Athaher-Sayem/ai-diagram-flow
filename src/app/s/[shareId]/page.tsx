import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SharedLesson } from "@/components/SharedLesson";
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
  if (!stored) return { title: "Shared lesson not found — Theater Mode" };
  return {
    title: `${stored.scene.title} — Theater Mode`,
    description: `A shared theater-mode visual lesson: ${stored.topic}`,
  };
}

export default async function SharedLessonPage({ params }: PageProps) {
  const { shareId } = await params;
  const stored = await loadSharedLesson(shareId);
  if (!stored) notFound();

  return (
    <SharedLesson
      lesson={{
        id: stored.id,
        topic: stored.topic,
        positioned: stored.positioned,
        turns: stored.turns,
        isExample: false,
        saved: true,
        shareId: stored.shareId ?? shareId,
      }}
    />
  );
}
