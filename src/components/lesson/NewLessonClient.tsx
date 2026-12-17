"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { RotateCcw } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { LessonColophon } from "@/components/LessonColophon";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { LandingHero } from "@/components/landing/LandingHero";
import {
  TEMPLATE_CHOICE_OPTIONS,
  TemplatePicker,
} from "@/components/landing/TemplatePicker";
import type { TemplateChoice } from "@/lib/lessons/input";
import { LessonView } from "./LessonView";
import { useLessonSession } from "./useLessonSession";

function parseTemplateChoice(raw: string | null): TemplateChoice {
  const match = TEMPLATE_CHOICE_OPTIONS.find((option) => option.value === raw);
  return match ? match.value : "auto";
}

function buildNewLessonPath(topic: string, template: TemplateChoice): string {
  const params = new URLSearchParams({ topic });
  if (template !== "auto") params.set("template", template);
  return `/new?${params.toString()}`;
}

function GenerationErrorPanel({
  message,
  initialTopic,
  initialTemplate,
  onRetry,
}: {
  message: string;
  initialTopic: string;
  initialTemplate: TemplateChoice;
  onRetry: (topic: string, template: TemplateChoice) => void;
}) {
  const inputId = useId();
  const errorId = useId();
  const [topic, setTopic] = useState(initialTopic);
  const [template, setTemplate] = useState<TemplateChoice>(initialTemplate);
  const [inputError, setInputError] = useState<string | null>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = topic.trim();
    if (!value) {
      setInputError("Enter a topic or paste study material first.");
      return;
    }
    setInputError(null);
    onRetry(value, template);
  }

  return (
    <section className="new-error" aria-labelledby="new-error-title">
      <p className="eyebrow">Something went wrong</p>
      <h1 id="new-error-title" className="new-error-title">
        We couldn&apos;t build this lesson yet.
      </h1>
      <div className="answer-banner is-error" role="alert" data-testid="new-generation-error">
        <span>{message}</span>
      </div>

      <form className="new-error-form" onSubmit={handleSubmit} role="search" aria-label="Try a lesson again">
        <label htmlFor={inputId} className="landing-prompt-label">
          Topic or study material
        </label>
        <textarea
          id={inputId}
          value={topic}
          onChange={(event) => {
            setTopic(event.target.value);
            if (inputError) setInputError(null);
          }}
          rows={3}
          maxLength={18_000}
          aria-invalid={inputError ? true : undefined}
          aria-describedby={inputError ? errorId : undefined}
        />
        {inputError ? (
          <p id={errorId} className="field-error" role="alert">
            {inputError}
          </p>
        ) : null}
        <TemplatePicker
          value={template}
          onChange={setTemplate}
          legend="Diagram template"
          compact
        />
        <div className="new-error-actions">
          <button type="submit" className="btn btn-primary">
            <RotateCcw size={15} aria-hidden="true" />
            Try again
          </button>
          <Link className="btn btn-outline" href="/">
            Back to start
          </Link>
        </div>
      </form>
    </section>
  );
}

function AutoNewLesson({
  topic,
  template,
}: {
  topic: string;
  template: TemplateChoice;
}) {
  const router = useRouter();
  const session = useLessonSession({
    initialLesson: null,
    pathMode: "creating",
    autoStart: { topic, template },
    onPathChange: (path) => {
      window.history.replaceState(null, "", path);
    },
  });

  const [editTopic, setEditTopic] = useState(topic);
  const [editTemplate, setEditTemplate] = useState<TemplateChoice>(template);

  const generationError = session.generation.error;
  const showErrorPanel = Boolean(
    generationError &&
      !session.lesson?.plan &&
      !session.lesson?.positioned &&
      !session.generation.diagramError,
  );

  function retryFromPanel(nextTopic: string, nextTemplate: TemplateChoice) {
    setEditTopic(nextTopic);
    setEditTemplate(nextTemplate);
    window.history.replaceState(null, "", buildNewLessonPath(nextTopic, nextTemplate));
    session.actions.startGeneration(nextTopic, nextTemplate);
  }

  return (
    <div className="phase-one-app daylight-app">
      <SiteHeader />
      <main id="main-content" className="site-shell app-main">
        {showErrorPanel && generationError ? (
          <GenerationErrorPanel
            key={`${generationError.message}-${generationError.code ?? ""}`}
            message={generationError.message}
            initialTopic={editTopic}
            initialTemplate={editTemplate}
            onRetry={retryFromPanel}
          />
        ) : (
          <LessonView
            sessionKey="new-lesson"
            session={session}
            mode="creating"
            onCancelGeneration={() => {
              session.actions.cancelGeneration();
              router.push("/");
            }}
          />
        )}
      </main>
      <LessonColophon />
    </div>
  );
}

/** Client entry for /new used inside a Suspense boundary by the route page. */
export function NewLessonPage({
  topic: rawTopic,
  template: rawTemplate,
}: {
  topic: string;
  template: string | null;
}) {
  const topic = rawTopic.trim();
  const template = parseTemplateChoice(rawTemplate);

  if (!topic) {
    return (
      <div className="phase-one-app daylight-app">
        <SiteHeader />
        <main id="main-content" className="site-shell app-main">
          <section className="new-empty" aria-labelledby="new-empty-title">
            <p className="eyebrow">New lesson</p>
            <h1 id="new-empty-title" className="new-error-title">
              What should we make clear?
            </h1>
            <p className="landing-lede">
              Type a topic or paste study material below, then choose a diagram template or let the
              planner pick one.
            </p>
            <LandingHero />
          </section>
        </main>
        <LessonColophon />
      </div>
    );
  }

  return <AutoNewLesson key={`${template}\u0000${topic}`} topic={topic} template={template} />;
}
