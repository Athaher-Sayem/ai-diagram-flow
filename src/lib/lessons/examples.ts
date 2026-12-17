import { EXAMPLE_TOPICS } from "@/lib/exampleTopics";
import type { LayoutOverride, PositionedScene } from "@/lib/scene/layout";
import { layoutScene } from "@/lib/scene/layout";
import { aiModelScene } from "@/lib/scene/storyboards/ai-model";
import { redisLayoutOverride, redisScene } from "@/lib/scene/storyboards/redis";
import { websocketScene } from "@/lib/scene/storyboards/websocket";
import { EXAMPLE_TURNS } from "./exampleAnswers";
import { buildExamplePlan } from "./examplePlans";
import type { ExampleLesson } from "./types";

let cachedExamples: Promise<ExampleLesson[]> | null = null;

async function buildExamples(): Promise<ExampleLesson[]> {
  const [redis, websocket, ai] = await Promise.all([
    layoutScene(redisScene, redisLayoutOverride as LayoutOverride),
    layoutScene(websocketScene),
    layoutScene(aiModelScene),
  ]);

  const positioned: Record<string, PositionedScene> = {
    redis,
    websocket,
    "ai-model": ai,
  };

  return EXAMPLE_TOPICS.map((topic) => ({
    exampleId: topic.id,
    lesson: {
      id: `example-${topic.id}`,
      topic: topic.title,
      positioned: positioned[topic.id],
      turns: structuredClone(EXAMPLE_TURNS[topic.id]),
      plan: buildExamplePlan(
        topic.id,
        positioned[topic.id],
        structuredClone(EXAMPLE_TURNS[topic.id]),
      ),
      isExample: true,
      saved: false,
      material: null,
    },
  }));
}

/** Server-side: builds (once) and returns the three saved example lessons. */
export function getExampleLessons(): Promise<ExampleLesson[]> {
  cachedExamples ??= buildExamples();
  return cachedExamples;
}

export async function getExampleLessonById(lessonId: string): Promise<ExampleLesson | null> {
  const examples = await getExampleLessons();
  return examples.find((example) => example.lesson.id === lessonId) ?? null;
}

/** Resolves an example route slug ("redis", "websocket", "ai-model"). */
export async function getExampleLessonBySlug(slug: string): Promise<ExampleLesson | null> {
  const examples = await getExampleLessons();
  return (
    examples.find(
      (example) => example.exampleId === slug || example.lesson.id === `example-${slug}`,
    ) ?? null
  );
}
