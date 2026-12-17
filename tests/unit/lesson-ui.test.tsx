import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ChapterArticle } from "@/components/lesson/ChapterArticle";
import { ChapterRail } from "@/components/lesson/ChapterRail";
import { CheckpointCard } from "@/components/lesson/CheckpointCard";
import { LessonMasthead } from "@/components/lesson/LessonMasthead";
import { StagePlaceholder } from "@/components/lesson/StagePlaceholder";
import { chooseActiveBlock, type SyncBlock } from "@/components/lesson/useReadAlongSync";
import type { ChapterView } from "@/lib/lessons/view";
import type { LessonSessionLesson } from "@/components/lesson/useLessonSession";
import { makeValidPlan } from "../fixtures/lesson-plan";
import { TINY_POSITIONED } from "../fixtures/positioned-scene";

const chapter: ChapterView = {
  id: "overview",
  index: 1,
  heading: "Queue the job",
  takeaway: "The API replies before slow work finishes.",
  checkpoint: { question: "Why queue the job?", answer: "So the user does not wait." },
  stepIds: ["s1", "s2"],
  anchorStepIndex: 0,
  section: {
    id: "overview",
    heading: "Queue the job",
    stepIds: ["s1", "s2"],
    body: "The **API** accepts the job and hands it to a worker.",
  },
  turnIndex: 0,
  addedByTurn: false,
};

describe("CheckpointCard", () => {
  it("hides when there is no checkpoint and reveals the answer on toggle", () => {
    const { rerender } = render(<CheckpointCard checkpoint={null} chapterNumber={1} />);
    expect(screen.queryByTestId("checkpoint-card")).not.toBeInTheDocument();

    rerender(
      <CheckpointCard
        checkpoint={{ question: "Why queue the job?", answer: "So the user does not wait." }}
        chapterNumber={2}
      />,
    );
    const card = screen.getByTestId("checkpoint-card");
    expect(within(card).getByText("Self-check · Chapter 2")).toBeInTheDocument();
    const button = screen.getByRole("button", { name: "Reveal answer" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    const answerId = button.getAttribute("aria-controls")!;
    const answer = document.getElementById(answerId) as HTMLElement;
    expect(answer).toBeTruthy();
    expect(answer).toHaveAttribute("hidden");

    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(button).toHaveTextContent("Hide answer");
    expect(answer).not.toHaveAttribute("hidden");
    expect(answer).toHaveTextContent("So the user does not wait.");

    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(answer).toHaveAttribute("hidden");
  });
});

describe("ChapterRail", () => {
  const chapters: ChapterView[] = [
    chapter,
    { ...chapter, id: "retry", index: 2, heading: "Retry later", addedByTurn: true },
  ];

  it("marks the active chapter and reports chapter clicks", () => {
    const onSelect = vi.fn();
    render(
      <ChapterRail chapters={chapters} activeChapterId="retry" onSelectChapter={onSelect} />,
    );
    const nav = screen.getByRole("navigation", { name: "Chapters" });
    const links = within(nav).getAllByRole("link");
    expect(links).toHaveLength(2);
    expect(links[0]).not.toHaveAttribute("aria-current");
    expect(links[1]).toHaveAttribute("aria-current", "location");
    expect(links[1]).toHaveTextContent("New");
    fireEvent.click(links[0]);
    expect(onSelect).toHaveBeenCalledWith("overview");
  });

  it("renders nothing without chapters", () => {
    const { container } = render(
      <ChapterRail chapters={[]} activeChapterId={null} onSelectChapter={() => undefined} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe("ChapterArticle", () => {
  it("renders prose, figures, checkpoint and follow-up-added badge", () => {
    const { rerender } = render(
      <ChapterArticle chapter={chapter} scene={TINY_POSITIONED.scene} streamingTurnIndex={null} />,
    );
    const article = screen.getByTestId("chapter-article");
    expect(article).toHaveAttribute("id", "chapter-overview");
    expect(article).toHaveAttribute("data-readalong-block");
    expect(article).toHaveAttribute("data-chapter-id", "overview");
    expect(article).toHaveAttribute("data-step-index", "0");
    expect(screen.getByRole("heading", { name: "Queue the job" })).toBeInTheDocument();
    expect(screen.getByText("The API replies before slow work finishes.")).toBeInTheDocument();
    expect(screen.getByText("API")).toBeInTheDocument();
    expect(screen.getByTestId("chapter-figure")).toBeInTheDocument();
    expect(screen.getByTestId("checkpoint-card")).toBeInTheDocument();
    expect(screen.queryByText(/Writing this chapter/)).not.toBeInTheDocument();

    rerender(
      <ChapterArticle
        chapter={{
          ...chapter,
          id: "retry",
          index: 4,
          section: { ...chapter.section!, body: "" },
          checkpoint: null,
          addedByTurn: true,
          turnIndex: 1,
        }}
        scene={TINY_POSITIONED.scene}
        streamingTurnIndex={1}
        embeddedInFollowUp
      />,
    );
    expect(screen.getByText(/Chapter 4/)).toHaveTextContent("New");
    expect(screen.getByText("Writing this chapter…")).toBeInTheDocument();
    expect(screen.queryByTestId("checkpoint-card")).not.toBeInTheDocument();
  });

  it("renders code figures with highlighted lines", () => {
    const codeChapter: ChapterView = {
      ...chapter,
      id: "code",
      heading: "Code chapter",
      stepIds: ["s1"],
      section: { id: "code", heading: "Code chapter", stepIds: ["s1"], body: "Some prose." },
    };
    render(
      <ChapterArticle
        chapter={codeChapter}
        scene={{
          ...TINY_POSITIONED.scene,
          steps: [
            {
              ...TINY_POSITIONED.scene.steps[0],
              code: {
                file: "queue.js",
                language: "js",
                source: "await queue.add(job);\nreturn ok;",
                highlight: [2],
              },
            },
          ],
        }}
        streamingTurnIndex={null}
      />,
    );
    expect(screen.getByTestId("chapter-code-figure")).toBeInTheDocument();
    expect(screen.getByText("queue.js")).toBeInTheDocument();
    expect(screen.getByLabelText("queue.js code from step 1")).toBeInTheDocument();
    expect(document.querySelectorAll(".code-line")).toHaveLength(2);
    expect(document.querySelectorAll(".code-line.is-highlight")).toHaveLength(1);
  });
});

describe("LessonMasthead", () => {
  const lesson: LessonSessionLesson = {
    id: "lesson-1",
    topic: "How caching works",
    positioned: TINY_POSITIONED,
    turns: [],
    plan: makeValidPlan(),
    isExample: false,
    saved: true,
    cached: true,
    shareId: null,
  };

  it("shows mode kicker, meta, theater and share controls", () => {
    const onPlayTheater = vi.fn();
    const onShare = vi.fn();
    render(
      <LessonMasthead
        lesson={lesson}
        mode="saved"
        chapterCount={3}
        stepCount={6}
        estimatedMinutes={4}
        canPlayTheater
        onPlayTheater={onPlayTheater}
        canShare
        onShare={onShare}
        shareState={{ status: "idle" }}
      />,
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      TINY_POSITIONED.scene.title,
    );
    expect(screen.getByText("How caching works")).toBeInTheDocument();
    expect(screen.getByText("3 chapters")).toBeInTheDocument();
    expect(screen.getByText("From cache")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Play in theater" }));
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    expect(onPlayTheater).toHaveBeenCalledTimes(1);
    expect(onShare).toHaveBeenCalledTimes(1);
  });

  it("shows shared read-only state and copied/error share status", () => {
    const { rerender } = render(
      <LessonMasthead
        lesson={{ ...lesson, cached: false }}
        mode="shared"
        chapterCount={3}
        stepCount={6}
        estimatedMinutes={null}
        canPlayTheater={false}
        onPlayTheater={() => undefined}
        canShare={false}
        shareState={{ status: "idle" }}
      />,
    );
    expect(screen.getByText("Shared lesson · read only")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Play in theater" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Share" })).not.toBeInTheDocument();
    expect(screen.queryByText("From cache")).not.toBeInTheDocument();

    rerender(
      <LessonMasthead
        lesson={lesson}
        mode="saved"
        chapterCount={3}
        stepCount={6}
        estimatedMinutes={4}
        canPlayTheater
        onPlayTheater={() => undefined}
        canShare
        onShare={() => undefined}
        shareState={{ status: "copied", url: "https://example.com/s/abc" }}
      />,
    );
    expect(screen.getByRole("button", { name: "Link copied" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("https://example.com/s/abc");

    rerender(
      <LessonMasthead
        lesson={lesson}
        mode="saved"
        chapterCount={3}
        stepCount={6}
        estimatedMinutes={4}
        canPlayTheater
        onPlayTheater={() => undefined}
        canShare
        onShare={() => undefined}
        shareState={{ status: "error", message: "Could not create a share link." }}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Could not create a share link.");
  });
});

describe("StagePlaceholder", () => {
  it("shows planning stages and plan info while loading", () => {
    render(
      <StagePlaceholder
        variant="loading"
        plan={makeValidPlan()}
        stages={[
          { id: "planning", label: "Planning chapters and checkpoints", status: "done" },
          { id: "building", label: "Drawing the scene while writing chapters", status: "current", note: "Attempt 1" },
        ]}
        onCancel={() => undefined}
      />,
    );
    expect(screen.getByTestId("stage-placeholder")).toHaveAttribute("role", "status");
    expect(screen.getByText("Drawing the scene from your outline")).toBeInTheDocument();
    expect(screen.getByText(/Outline ready: 3 chapters/)).toBeInTheDocument();
    expect(screen.getByText("Attempt 1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
  });

  it("shows failure state with retry and diagram-specific label", () => {
    const onRetry = vi.fn();
    const { rerender } = render(
      <StagePlaceholder
        variant="diagram-failed"
        message="The scene did not pass validation."
        onRetry={onRetry}
      />,
    );
    expect(screen.getByTestId("stage-placeholder")).toHaveAttribute("role", "alert");
    expect(screen.getByText("The diagram could not be drawn")).toBeInTheDocument();
    expect(screen.getByText("The scene did not pass validation.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry diagram" }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    rerender(
      <StagePlaceholder variant="error" message="Something broke." onRetry={onRetry} />,
    );
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
  });
});

describe("chooseActiveBlock", () => {
  const blocks: SyncBlock[] = [
    { id: "a", chapterId: "c1", stepIndex: 0, top: 0, bottom: 200 },
    { id: "b", chapterId: "c2", stepIndex: 2, top: 300, bottom: 500 },
    { id: "c", chapterId: "c3", stepIndex: 4, top: 600, bottom: 800 },
  ];

  it("picks the block containing the reading line, else the nearest one", () => {
    expect(chooseActiveBlock([], 100)).toBeNull();
    expect(chooseActiveBlock(blocks, 120)?.id).toBe("a");
    expect(chooseActiveBlock(blocks, 240)?.id).toBe("a");
    expect(chooseActiveBlock(blocks, 260)?.id).toBe("b");
    expect(chooseActiveBlock(blocks, 280)?.id).toBe("b");
    expect(chooseActiveBlock(blocks, 900)?.id).toBe("c");
    expect(chooseActiveBlock([...blocks].reverse(), 650)?.id).toBe("c");
  });
});
