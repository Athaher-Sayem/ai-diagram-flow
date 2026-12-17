import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SavedLessonClient } from "@/components/lesson/SavedLessonClient";
import { getExampleLessonBySlug } from "@/lib/lessons/examples";

type PageProps = { params: Promise<{ exampleId: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { exampleId } = await params;
  const example = await getExampleLessonBySlug(exampleId);
  if (!example) return { title: "Example not found" };
  return {
    title: example.lesson.positioned.scene.title,
    description: `Hand-built example lesson: ${example.lesson.topic}`,
  };
}

export function generateStaticParams() {
  return [{ exampleId: "redis" }, { exampleId: "websocket" }, { exampleId: "ai-model" }];
}

export default async function ExampleLessonPage({ params }: PageProps) {
  const { exampleId } = await params;
  const example = await getExampleLessonBySlug(exampleId);
  if (!example) notFound();
  return <SavedLessonClient initialLesson={example.lesson} pathMode="example" />;
}
