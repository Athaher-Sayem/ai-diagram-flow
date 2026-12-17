import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { DiagramPlate } from "@/components/diagrams/DiagramPlate";
import { EXAMPLE_TOPICS } from "@/lib/exampleTopics";
import type { ExampleLesson } from "@/lib/lessons/types";

/** Editorial cover card for one of the three hand-built example lessons. */
export function ExampleCover({ example }: { example: ExampleLesson }) {
  const meta = EXAMPLE_TOPICS.find((topic) => topic.id === example.exampleId);
  const scene = example.lesson.positioned.scene;
  return (
    <article className="example-cover">
      <Link href={`/examples/${example.exampleId}`} className="example-cover-link">
        <span className="sr-only">
          Play the example: {meta?.cardTitle ?? example.lesson.topic}.{" "}
        </span>
        <div className="example-cover-top">
          <span className="cover-index">{meta?.index ?? "00"}</span>
          <span className="template-chip">{scene.template}</span>
        </div>
        <DiagramPlate
          positioned={example.lesson.positioned}
          activeStepIndex={1}
          title={scene.title}
          className="example-cover-plate"
        />
        <div className="example-cover-body">
          <h3 className="example-cover-title">{scene.title}</h3>
          <p className="example-cover-desc">{meta?.description ?? example.lesson.topic}</p>
          <span className="example-cover-cta">
            Play lesson <ArrowUpRight size={16} aria-hidden="true" />
          </span>
        </div>
      </Link>
    </article>
  );
}
