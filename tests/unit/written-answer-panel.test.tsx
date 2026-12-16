import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  WrittenAnswerPanel,
  sectionAnchorId,
  type AnswerViewState,
} from "@/components/answer/WrittenAnswerPanel";
import type { LessonTurn } from "@/lib/lessons/types";
import { makeValidScene } from "../fixtures/scenes";

const scene = makeValidScene();

const initialTurn: LessonTurn = {
  id: "turn-1",
  question: null,
  followUps: ["What happens when a job fails?", "How should retries be delayed?"],
  sections: [
    {
      id: "accept",
      heading: "Accept the job",
      stepIds: ["s1"],
      body: "The API accepts the job and hands it to a worker.\n\n```js\nawait queue.add(job);\n```",
    },
    {
      id: "work",
      heading: "Worker loads the row",
      stepIds: ["s2"],
      body: "The worker reads the job row from the **database**.",
    },
    {
      id: "wrap-up",
      heading: "Tell the client",
      stepIds: ["s4", "s5", "s6"],
      body: "The API replies quickly and failed jobs are retried.",
    },
  ],
};

function makeAnswer(overrides: Partial<AnswerViewState> = {}): AnswerViewState {
  return {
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
    ...overrides,
  };
}

function baseProps(overrides: Partial<React.ComponentProps<typeof WrittenAnswerPanel>> = {}) {
  return {
    lesson: {
      id: "lesson-1",
      topic: "How a tiny job queue works",
      turns: [initialTurn],
      isExample: false,
      saved: true,
    },
    scene,
    activeStepId: "s1",
    answer: makeAnswer(),
    onJumpToStep: vi.fn(),
    ...overrides,
  };
}

describe("WrittenAnswerPanel", () => {
  it("renders sections, markdown and code blocks, and marks the active step's section", () => {
    const { container, rerender } = render(<WrittenAnswerPanel {...baseProps()} />);

    expect(screen.getByRole("heading", { level: 2, name: "How a tiny job queue works" })).toBeInTheDocument();
    expect(screen.getByText(/The API accepts the job and hands it to a worker/)).toBeInTheDocument();
    expect(screen.getByLabelText("js code block")).toHaveTextContent("await queue.add(job);");
    expect(screen.getByText("database").tagName).toBe("STRONG");

    const acceptBlock = container.querySelector('[data-section-id="accept"]')!;
    expect(acceptBlock).toHaveClass("is-active");
    expect(screen.getByRole("button", { name: /Accept the job/ })).toHaveTextContent("On stage now");
    expect(screen.getByRole("link", { name: "Accept the job" })).toHaveAttribute("aria-current", "true");

    rerender(<WrittenAnswerPanel {...baseProps({ activeStepId: "s2" })} />);
    expect(container.querySelector('[data-section-id="accept"]')).not.toHaveClass("is-active");
    expect(container.querySelector('[data-section-id="work"]')).toHaveClass("is-active");
    expect(screen.getByRole("button", { name: /Worker loads the row/ })).toHaveTextContent("On stage now");
    expect(screen.getByRole("link", { name: "Worker loads the row" })).toHaveAttribute(
      "aria-current",
      "true",
    );
  });

  it("jumps the stage when a section heading or TOC entry is clicked", async () => {
    const user = userEvent.setup();
    const onJumpToStep = vi.fn();
    render(<WrittenAnswerPanel {...baseProps({ onJumpToStep })} />);

    await user.click(screen.getByRole("button", { name: /Worker loads the row/ }));
    expect(onJumpToStep).toHaveBeenLastCalledWith(1);

    await user.click(screen.getByRole("button", { name: /Tell the client/ }));
    expect(onJumpToStep).toHaveBeenLastCalledWith(3);

    await user.click(screen.getByRole("link", { name: "Tell the client" }));
    expect(onJumpToStep).toHaveBeenLastCalledWith(3);
    expect(onJumpToStep).toHaveBeenCalledTimes(3);
    expect(document.getElementById(sectionAnchorId(0, "accept"))).toBeInTheDocument();
  });

  it("submits a typed follow-up, validates short questions, and sends suggestion chips", async () => {
    const user = userEvent.setup();
    const answer = makeAnswer();
    render(<WrittenAnswerPanel {...baseProps({ answer })} />);

    const input = screen.getByLabelText("Ask a follow-up question");
    const submit = screen.getByRole("button", { name: "Send follow-up question" });
    expect(submit).toBeDisabled();

    fireEvent.change(input, { target: { value: "ab" } });
    fireEvent.submit(input.closest("form")!);
    expect(screen.getByRole("alert")).toHaveTextContent("at least 3 characters");
    expect(answer.onFollowUp).not.toHaveBeenCalled();

    await user.clear(input);
    await user.type(input, "How does polling work?");
    expect(submit).toBeEnabled();
    await user.click(submit);
    expect(answer.onFollowUp).toHaveBeenCalledWith("How does polling work?");
    expect(input).toHaveValue("");

    await user.click(screen.getByRole("button", { name: "How should retries be delayed?" }));
    expect(answer.onFollowUp).toHaveBeenLastCalledWith("How should retries be delayed?");
    expect(answer.onFollowUp).toHaveBeenCalledTimes(2);
  });

  it("disables follow-ups for unsaved generated lessons but allows them for examples", () => {
    const { rerender } = render(
      <WrittenAnswerPanel
        {...baseProps({
          lesson: { ...baseProps().lesson, isExample: false, saved: false },
        })}
      />,
    );
    expect(screen.queryByLabelText("Ask a follow-up question")).not.toBeInTheDocument();
    expect(screen.getByText(/follow-ups become available once this lesson is saved/i)).toBeInTheDocument();

    rerender(
      <WrittenAnswerPanel
        {...baseProps({
          lesson: { ...baseProps().lesson, isExample: true, saved: false },
        })}
      />,
    );
    expect(screen.getByLabelText("Ask a follow-up question")).toBeInTheDocument();
  });

  it("shows real-time pending states for the initial answer and follow-ups", () => {
    const { rerender } = render(
      <WrittenAnswerPanel
        {...baseProps({
          lesson: { ...baseProps().lesson, turns: [] },
          answer: makeAnswer({ initialStreaming: true, streamingTurnIndex: 0 }),
        })}
      />,
    );
    expect(screen.getByText("Writing the complete answer…")).toBeInTheDocument();
    expect(screen.getByText(/ask a follow-up once the written answer finishes/i)).toBeInTheDocument();

    const pendingTurn: LessonTurn = {
      id: "turn-1",
      question: null,
      followUps: [],
      sections: [
        { id: "accept", heading: "Accept the job", stepIds: ["s1"], body: "Partial answer so far" },
        { id: "work", heading: "Worker loads the row", stepIds: ["s2"], body: "" },
      ],
    };
    rerender(
      <WrittenAnswerPanel
        {...baseProps({
          lesson: { ...baseProps().lesson, turns: [pendingTurn] },
          answer: makeAnswer({ initialStreaming: true, streamingTurnIndex: 0 }),
        })}
      />,
    );
    expect(screen.getByText("Partial answer so far")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Worker loads the row/ })).not.toBeInTheDocument();

    rerender(
      <WrittenAnswerPanel
        {...baseProps({
          answer: makeAnswer({
            followUpPending: true,
            followUpProgress: "Updating the scene",
            streamingTurnIndex: 1,
          }),
        })}
      />,
    );
    expect(screen.getByText("Updating the scene")).toBeInTheDocument();
    expect(screen.queryByLabelText("Ask a follow-up question")).not.toBeInTheDocument();
  });

  it("shows initial and follow-up errors with retry buttons", async () => {
    const user = userEvent.setup();
    const answer = makeAnswer({
      initialError: "The AI provider returned an empty answer.",
      followUpError: "The AI provider is busy.",
      lastFollowUpQuestion: "Why?",
    });
    render(<WrittenAnswerPanel {...baseProps({ answer })} />);

    expect(screen.getByText("The AI provider returned an empty answer.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Generate again" }));
    expect(answer.onRetryInitialAnswer).toHaveBeenCalledTimes(1);

    expect(screen.getByText("The AI provider is busy.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Try again/ }));
    expect(answer.onRetryFollowUp).toHaveBeenCalledTimes(1);
  });

  it("renders follow-up turns below the original answer with their question", () => {
    const followUpTurn: LessonTurn = {
      id: "turn-2",
      question: "How are failed jobs retried?",
      followUps: ["How many retries?"],
      sections: [
        {
          id: "wrap-up",
          heading: "Tell the client",
          stepIds: ["s4", "s5", "s6"],
          body: "A delayed retry waits before trying again.",
        },
      ],
    };
    render(
      <WrittenAnswerPanel
        {...baseProps({
          lesson: { ...baseProps().lesson, turns: [initialTurn, followUpTurn] },
        })}
      />,
    );

    const followUp = screen.getByRole("region", { name: "Follow-up: How are failed jobs retried?" });
    expect(within(followUp).getByText("A delayed retry waits before trying again.")).toBeInTheDocument();
    expect(within(followUp).getByText("Follow-up")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "How many retries?" })).toBeInTheDocument();
  });

  it("renders a diagram-less fallback answer without step links, TOC or follow-ups", () => {
    const fallbackTurn: LessonTurn = {
      id: "turn-answer",
      question: null,
      followUps: [],
      sections: [
        {
          id: "answer",
          heading: "Answer",
          stepIds: [],
          body: "A job queue lets an API reply before slow work finishes.",
        },
      ],
    };
    render(
      <WrittenAnswerPanel
        lesson={{
          id: "lesson-failed",
          topic: "Explain job queues",
          turns: [fallbackTurn],
          isExample: false,
          saved: false,
        }}
        scene={null}
        activeStepId={null}
        answer={makeAnswer()}
        allowFollowUps={false}
      />,
    );

    expect(screen.getByRole("heading", { level: 3, name: "Answer" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Answer/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("In this answer")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Ask a follow-up question")).not.toBeInTheDocument();
    expect(screen.getByText("Written answer only")).toBeInTheDocument();
    expect(screen.getByText(/job queue lets an API reply/i)).toBeInTheDocument();
  });
});
