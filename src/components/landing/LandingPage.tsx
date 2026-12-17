import Link from "next/link";
import { BookOpen, MousePointerClick, Sparkles } from "lucide-react";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { LessonColophon } from "@/components/LessonColophon";
import { DiagramPlate } from "@/components/diagrams/DiagramPlate";
import type { ExampleLesson } from "@/lib/lessons/types";
import { ExampleCover } from "./ExampleCover";
import { LandingHero } from "./LandingHero";

/** Daylight editorial landing page: hero prompt + featured blueprint + examples. */
export function LandingPage({ examples }: { examples: ExampleLesson[] }) {
  const featured = examples[0];

  return (
    <div className="phase-one-app daylight-app landing-app">
      <SiteHeader active="home" />
      <main id="main-content">
        <section className="landing-hero-section" aria-labelledby="landing-heading">
          <div className="site-shell landing-hero-grid">
            <div className="landing-hero-copy">
              <p className="eyebrow landing-kicker">Visual lessons that show the machinery</p>
              <h1 id="landing-heading" className="landing-title">
                See what happens <em>behind the scenes.</em>
              </h1>
              <p className="landing-lede">
                Type any topic or paste your notes. We plan the chapters, draw a blueprint stage and
                write the explanation — then let you read along while the diagram moves with you.
              </p>
              <LandingHero />
            </div>

            <div className="landing-hero-plate">
              <div className="hero-plate-head">
                <span className="eyebrow">Featured plate</span>
                <span className="template-chip">{featured?.lesson.positioned.scene.template ?? "architecture"}</span>
              </div>
              {featured ? (
                <DiagramPlate
                  positioned={featured.lesson.positioned}
                  activeStepIndex={4}
                  title={featured.lesson.positioned.scene.title}
                />
              ) : null}
              <p className="hero-plate-caption">
                Every lesson is drawn from a validated scene script on our own stage — never AI-drawn
                SVG or HTML. Drag to pan, zoom with Ctrl/⌘ + wheel, or follow each chapter step by
                step.
              </p>
              {featured ? (
                <Link className="text-link" href={`/examples/${featured.exampleId}`}>
                  Open the featured lesson →
                </Link>
              ) : null}
            </div>
          </div>
        </section>

        <section className="site-shell landing-examples" aria-labelledby="examples-heading">
          <div className="section-head">
            <div>
              <p className="eyebrow">Hand-built examples</p>
              <h2 id="examples-heading" className="landing-section-title">
                Start with a cover you can open right now.
              </h2>
            </div>
            <p className="section-note">
              Three complete lessons authored by hand: no waiting, no AI call — just open and read.
            </p>
          </div>
          <div className="example-grid">
            {examples.map((example) => (
              <ExampleCover key={example.exampleId} example={example} />
            ))}
          </div>
        </section>

        <section className="site-shell landing-how" aria-labelledby="how-heading">
          <p className="eyebrow">How a lesson works</p>
          <h2 id="how-heading" className="landing-section-title">
            Plan the chapters. Draw the blueprint. Read and check yourself.
          </h2>
          <ol className="how-grid">
            <li className="how-card">
              <span className="how-icon" aria-hidden="true">
                <Sparkles size={18} />
              </span>
              <h3>1 · Outline first</h3>
              <p>
                The planner proposes chapters, takeaways, self-check questions and a step skeleton
                before any prose is written.
              </p>
            </li>
            <li className="how-card">
              <span className="how-icon" aria-hidden="true">
                <MousePointerClick size={18} />
              </span>
              <h3>2 · A stage you can move</h3>
              <p>
                The scene is drawn from a validated script. Drag to pan, zoom in on the detail, and the
                camera follows the active step while you read.
              </p>
            </li>
            <li className="how-card">
              <span className="how-icon" aria-hidden="true">
                <BookOpen size={18} />
              </span>
              <h3>3 · Read, reveal, ask</h3>
              <p>
                Each chapter ends with a quick recall card. Ask follow-ups at the bottom; the plan decides
                whether the diagram needs new steps or can answer as it is.
              </p>
            </li>
          </ol>
        </section>
      </main>
      <LessonColophon />
    </div>
  );
}
