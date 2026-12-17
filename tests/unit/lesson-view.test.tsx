import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { LessonView } from "@/components/lesson/LessonView";
import type {
  AnswerViewState,
  ShareState,
} from "@/lib/client/session-types";
import { createGenerationStages } from "@/lib/client/generation-stages";
import type {
  LessonGenerationState,
  UseLessonSessionResult,
} from "@/components/lesson/useLessonSession";
import type { LessonPlan } from "@/lib/lessons/plan";
import type { ClientLesson, LessonTurn } from "@/lib/lessons/types";
import { makeChapter, makePlanForScene } from "../fixtures/lesson-plan";
import { TINY_POSITIONED, TINY_SCENE } from "../fixtures/positioned-scene";

vi.mock("@/components/theater/StageCanvas", () => ({
  StageCanvas: ({
    caption,
    mode,
  }: {
    caption?: string;
    mode?: string;
  }) => (
    <div data-testid="stage-flow" data-mode={mode ?? "read-along"}>
      {caption}
    </div>
  ),
}));

vi.mock("@/components/theater/PlayerClock", () => ({
  PlayerClock: () => null,
}));

const originalRaf = window.requestAnimationFrame;

beforeAll(() => {
  // Run layout/scroll frames synchronously in jsdom.
  window.requestAnimationFrame = ((callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  }) as typeof window.requestAnimationFrame;
  window.cancelAnimationFrame = () => undefined;
});

afterAll(() => {
  window.requestAnimationFrame = originalRaf;
});

function basePlan(): LessonPlan {
  return makePlanForScene(TINY_SCENE);
}

function initialSections(plan: LessonPlan, prefix = "Body for") {
  return plan.chapters.map((chapter) => ({
    id: chapter.id,
    heading: chapter.heading,
    stepIds: [...chapter.stepIds],
    body: `${prefix} ${chapter.id}.`,
  }));
}

function initialLesson(overrides: Partial<ClientLesson> = {}): ClientLesson {
  const plan = overrides.plan ?? basePlan();
  return {
    id: "lesson-1",
    topic: "How a tiny queue works",
    positioned: TINY_POSITIONED,
    turns: [
      {
        id: "turn-initial",
        question: null,
        sections: initialSections(plan),
        followUps: ["What happens on retry?", "How is the queue stored?"],
      },
    ],
    plan,
    isExample: false,
    saved: true,
    cached: true,
    shareId: null,
    ...overrides,
  };
}

function makeSession(options: {
  lesson: ClientLesson | null;
  answer?: Partial<AnswerViewState>;
  generation?: Partial<LessonGenerationState>;
  shareState?: ShareState;
}): UseLessonSessionResult {
  const lesson = options.lesson
    ? {
        ...options.lesson,
        positioned: options.lesson.positioned ?? null,
        turns: options.lesson.turns as LessonTurn[],
        plan: options.lesson.plan ?? null,
      }
    : null;
  const answer: AnswerViewState = {
    initialStreaming: false,
    initialError: null,
    followUpPending: false,
    followUpError: null,
    followUpProgress: null,
    lastFollowUpQuestion: null,
    streamingTurnIndex: null,
    onFollowUp: vi.fn(),
    onRetryInitialAnswer: vi.fn(),
    onRetryFollowUp: vi.fn(),
    ...options.answer,
  };
  const generation: LessonGenerationState = {
    topic: "How a tiny queue works",
    template: "auto",
    stages: createGenerationStages(),
    status: "building",
    diagramError: null,
    error: null,
    ...options.generation,
  };
  return {
    lesson,
    answer,
    generation,
    shareState: options.shareState ?? { status: "idle" },
    sceneRevision: 1,
    savedVersion: 0,
    actions: {
      startGeneration: vi.fn(),
      cancelGeneration: vi.fn(),
      startFollowUp: vi.fn(),
      share: vi.fn(async () => undefined),
    },
  };
}

function lessonWithFollowUp(): ClientLesson {
  const base = basePlan();
  const eviction = makeChapter(
    "eviction",
    [{ craft: { visual: "kv", code: false } }],
    { stepIds: ["s5"] },
  );
  const plan: LessonPlan = {
    ...base,
    chapters: [...base.chapters, eviction],
  };
  const baseLesson = initialLesson({
    plan,
    // The initial answer only covers the chapters from the original outline.
    turns: [
      {
        id: "turn-initial",
        question: null,
        sections: initialSections(base),
        followUps: ["What happens on retry?", "How is the queue stored?"],
      },
    ],
  });
  return {
    ...baseLesson,
    turns: [
      ...baseLesson.turns,
      {
        id: "turn-2",
        question: "What about eviction?",
        sections: [
          {
            id: "eviction",
            heading: "Eviction",
            stepIds: ["s5"],
            body: "Eviction **removes** old entries.",
          },
          {
            id: "work",
            heading: "Progress recap",
            stepIds: [],
            body: "",
          },
        ],
        followUps: ["What is LRU?"],
      },
    ],
  };
}

describe("LessonView read-along", () => {
  it("renders the masthead, rail, chapters, stage caption and follow-up chapters", () => {
    const session = makeSession({
      lesson: lessonWithFollowUp(),
      answer: { streamingTurnIndex: 1 },
    });
    render(
      <LessonView
        sessionKey="lesson-1"
        session={session}
        mode="saved"
      />,
    );

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      TINY_SCENE.title,
    );
    expect(screen.getByText("Lesson · architecture")).toBeInTheDocument();
    expect(screen.getByText("4 chapters")).toBeInTheDocument();
    expect(screen.getByText("6 steps")).toBeInTheDocument();
    expect(screen.getByText("~5 min")).toBeInTheDocument();
    expect(screen.getByText("From cache")).toBeInTheDocument();

    // Initial chapters (3) are rendered in the reader; the follow-up chapter is
    // rendered inside the follow-up region with a New badge.
    const readerArticles = document.querySelectorAll(".lesson-reader > .chapter-article");
    expect(readerArticles).toHaveLength(3);
    expect(screen.getAllByTestId("checkpoint-card")).toHaveLength(4);

    const followUp = screen.getByTestId("follow-up-turn");
    expect(within(followUp).getByText("What about eviction?")).toBeInTheDocument();
    expect(within(followUp).getByText("Chapter 4 · New")).toBeInTheDocument();
    expect(within(followUp).getByText(/Eviction/)).toBeInTheDocument();
    expect(within(followUp).getByText("removes")).toBeInTheDocument();
    expect(within(followUp).getByText("Progress recap")).toBeInTheDocument();
    expect(within(followUp).getByText("Writing the follow-up answer…")).toBeInTheDocument();
    expect(
      screen.getByTestId("chapter-rail").querySelectorAll("a"),
    ).toHaveLength(4);

    const stage = screen.getByTestId("stage-flow");
    expect(stage).toHaveAttribute("data-mode", "read-along");
    expect(stage).toHaveTextContent("Step 1 of 6 · Queue the job");

    // Rail click scrolls and scrubs the stage to the chapter's first step.
    const scrollSpy = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollSpy;
    fireEvent.click(
      within(screen.getByTestId("chapter-rail")).getByRole("link", {
        name: /Check progress/,
      }),
    );
    expect(scrollSpy).toHaveBeenCalled();
    expect(stage).toHaveTextContent("Step 3 of 6 · Check progress");

    // Follow-up section jump button scrubs the stage as well.
    fireEvent.click(within(followUp).getByRole("button", { name: "Show step 3" }));
    expect(stage).toHaveTextContent("Step 3 of 6 · Check progress");

    // Keyboard step / chapter shortcuts update the player store.
    fireEvent.keyDown(document.body, { key: "ArrowRight" });
    expect(stage).toHaveTextContent(/Step 4 of 6/);
    fireEvent.keyDown(document.body, { key: "ArrowLeft" });
    expect(stage).toHaveTextContent("Step 3 of 6 · Check progress");

    // Composer suggestions are wired to the session follow-up handler.
    fireEvent.click(screen.getByRole("button", { name: "What is LRU?" }));
    expect(session.answer.onFollowUp).toHaveBeenCalledWith("What is LRU?");

    // Share button calls the session action.
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    expect(session.actions.share).toHaveBeenCalledTimes(1);
  });

  it("opens daylight theater with a single stage, closes from the button or Escape, and restores focus", async () => {
    const session = makeSession({ lesson: initialLesson() });
    render(<LessonView sessionKey="lesson-1" session={session} mode="saved" />);

    const trigger = screen.getByRole("button", { name: "Play in theater" });
    trigger.focus();
    fireEvent.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "Theater mode" });
    expect(dialog).toBeVisible();
    const stages = screen.getAllByTestId("stage-flow");
    expect(stages).toHaveLength(1);
    expect(stages[0]).toHaveAttribute("data-mode", "theater");
    expect(within(dialog).getByRole("button", { name: "Exit theater mode" })).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("button", { name: "Exit theater mode" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByTestId("stage-flow")).toHaveAttribute("data-mode", "read-along");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Play in theater" })).toHaveFocus(),
    );

    // F opens theater from the keyboard; Escape closes it and restores focus.
    fireEvent.keyDown(document.body, { key: "f" });
    expect(screen.getByRole("dialog", { name: "Theater mode" })).toBeVisible();
    fireEvent.keyDown(document.body, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Play in theater" })).toHaveFocus(),
    );
  });

  it("renders follow-up errors with retry, pending status, and read-only shared mode", () => {
    const session = makeSession({
      lesson: initialLesson({ saved: true }),
      answer: {
        followUpError: "The follow-up failed.",
        lastFollowUpQuestion: "What about eviction?",
        followUpPending: true,
        followUpProgress: "Checking whether the diagram needs an update",
      },
    });
    const onRetry = session.answer.onRetryFollowUp as ReturnType<typeof vi.fn>;
    const { rerender } = render(
      <LessonView sessionKey="lesson-1" session={session} mode="saved" />,
    );
    expect(screen.getByTestId("followup-error")).toHaveTextContent("The follow-up failed.");
    expect(screen.getByText("Checking whether the diagram needs an update")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    const shared = makeSession({ lesson: initialLesson({ saved: true }) });
    rerender(
      <LessonView
        sessionKey="lesson-shared"
        session={shared}
        mode="shared"
        readOnly
      />,
    );
    expect(screen.getByText("Shared lesson · read only")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Share" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Ask a follow-up question")).not.toBeInTheDocument();
  });

  it("shows shared link status and share errors on the masthead", () => {
    const session = makeSession({
      lesson: initialLesson(),
      shareState: { status: "copied", url: "https://example.com/s/abc123" },
    });
    const { rerender } = render(
      <LessonView sessionKey="lesson-1" session={session} mode="saved" />,
    );
    expect(screen.getByRole("button", { name: "Link copied" })).toBeInTheDocument();
    expect(screen.getByText("https://example.com/s/abc123")).toBeInTheDocument();

    rerender(
      <LessonView
        sessionKey="lesson-1"
        session={makeSession({
          lesson: initialLesson(),
          shareState: { status: "error", message: "Sharing is offline." },
        })}
        mode="saved"
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Sharing is offline.");
  });
});

describe("LessonView static creating states", () => {
  it("renders nothing without a lesson", () => {
    const session = makeSession({ lesson: null });
    const { container } = render(
      <LessonView sessionKey="none" session={session} mode="creating" />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the outline skeleton, placeholder, cancel and retry paths", () => {
    const plan = basePlan();
    const draft = initialLesson({
      id: "pending",
      positioned: null as unknown as ClientLesson["positioned"],
      plan,
      saved: false,
      cached: false,
      turns: [
        {
          id: "turn-initial",
          question: null,
          sections: plan.chapters.map((chapter) => ({
            id: chapter.id,
            heading: chapter.heading,
            stepIds: chapter.stepIds,
            body: "",
          })),
          followUps: [],
        },
      ],
    });
    const session = makeSession({
      lesson: draft,
      generation: { status: "building", topic: "How a tiny queue works", template: "loop" },
      answer: { streamingTurnIndex: 0, initialStreaming: true },
    });
    const onCancel = vi.fn();
    const { rerender } = render(
      <LessonView
        sessionKey="create"
        session={session}
        mode="creating"
        onCancelGeneration={onCancel}
      />,
    );
    expect(screen.getAllByText("Writing this chapter…")).toHaveLength(3);
    expect(screen.getByTestId("stage-placeholder")).toHaveTextContent(
      "Outline ready: 3 chapters",
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);

    // Diagram failure offers a retry wired to the session generation action.
    const retrySession = makeSession({
      lesson: draft,
      generation: {
        status: "diagram-failed",
        topic: "Retry me",
        template: "loop",
        diagramError: "The scene did not pass validation.",
      },
    });
    rerender(
      <LessonView
        sessionKey="create"
        session={retrySession}
        mode="creating"
      />,
    );
    expect(screen.getByTestId("stage-placeholder")).toHaveTextContent(
      "The scene did not pass validation.",
    );
    expect(screen.getByText("The diagram could not be drawn")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry diagram" }));
    expect(retrySession.actions.startGeneration).toHaveBeenCalledWith("Retry me", "loop");
  });

  it("retries generation from the diagram-failed placeholder and retries a failed answer", () => {
    const plan = basePlan();
    const draft = initialLesson({
      id: "pending",
      positioned: null as unknown as ClientLesson["positioned"],
      plan,
      saved: false,
      cached: false,
      turns: [],
    });
    const failed = makeSession({
      lesson: draft,
      generation: {
        status: "diagram-failed",
        topic: "Retry topic",
        template: "tree",
        diagramError: "Diagram validation failed.",
      },
      answer: { initialError: "The written answer failed." },
    });
    render(
      <LessonView sessionKey="create" session={failed} mode="creating" />,
    );
    expect(screen.getAllByRole("alert").some((node) => node.textContent?.includes("The written answer failed."))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Generate again" }));
    expect(failed.answer.onRetryInitialAnswer).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Diagram validation failed.")).toBeInTheDocument();

    // A completely different session instance with an error state triggers the
    // retry action with the current generation topic and template.
    const retried = makeSession({
      lesson: draft,
      generation: {
        status: "diagram-failed",
        topic: "Retry topic",
        template: "tree",
        diagramError: "Diagram validation failed.",
      },
    });
    const { container } = render(
      <LessonView sessionKey="create-2" session={retried} mode="creating" />,
    );
    fireEvent.click(within(container).getByRole("button", { name: "Retry diagram" }));
    expect(retried.actions.startGeneration).toHaveBeenCalledWith("Retry topic", "tree");
  });

  it("shows a reader skeleton before the outline arrives and an empty-plan placeholder on errors", () => {
    const session = makeSession({
      lesson: initialLesson({
        id: "pending",
        positioned: null as unknown as ClientLesson["positioned"],
        plan: null,
        turns: [],
        saved: false,
        cached: false,
      }),
      generation: { status: "connecting" },
    });
    const { container } = render(
      <LessonView sessionKey="create" session={session} mode="creating" />,
    );
    expect(container.querySelector(".reader-skeleton")).toBeTruthy();
    expect(screen.getByTestId("stage-placeholder")).toBeInTheDocument();

    const errorSession = makeSession({
      lesson: initialLesson({
        id: "pending",
        positioned: null as unknown as ClientLesson["positioned"],
        plan: null,
        turns: [],
        saved: false,
        cached: false,
      }),
      generation: {
        status: "error",
        error: {
          topic: "Broken",
          message: "The provider is unavailable.",
          retryable: true,
        },
      },
    });
    const { container: errorContainer } = render(
      <LessonView sessionKey="create-err" session={errorSession} mode="creating" />,
    );
    expect(within(errorContainer).getByText("The provider is unavailable.")).toBeInTheDocument();
    fireEvent.click(within(errorContainer).getByRole("button", { name: "Try again" }));
    expect(errorSession.actions.startGeneration).toHaveBeenCalledWith("How a tiny queue works", "auto");
  });

  it("renders a locked follow-up hint for unsaved creating lessons with a scene", () => {
    const session = makeSession({
      lesson: initialLesson({ saved: false }),
    });
    render(<LessonView sessionKey="creating-scene" session={session} mode="creating" />);
    expect(
      screen.getByText("Follow-ups become available once this lesson is saved."),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Ask a follow-up question")).not.toBeInTheDocument();
  });
});
