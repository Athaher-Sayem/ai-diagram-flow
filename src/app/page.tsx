import { LandingPage } from "@/components/landing/LandingPage";
import { getExampleLessons } from "@/lib/lessons/examples";

export default async function HomePage() {
  const examples = await getExampleLessons();
  return <LandingPage examples={examples} />;
}
