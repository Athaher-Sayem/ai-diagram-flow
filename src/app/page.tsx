import { TheaterApp } from "@/components/TheaterApp";
import { getExampleLessons } from "@/lib/lessons/examples";

export default async function HomePage() {
  const examples = await getExampleLessons();
  return <TheaterApp examples={examples} />;
}
