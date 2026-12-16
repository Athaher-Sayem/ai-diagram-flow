import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnswerViewState } from "@/components/answer/WrittenAnswerPanel";
import type { LessonEvent } from "@/lib/lessons/events";
import type { ClientLesson, ExampleLesson } from "@/lib/lessons/types";
import { TINY_POSITIONED, TINY_SCENE } from "../fixtures/positioned-scene";

type StreamScript = {
  events: LessonEvent[];
  error?: Error;
};

type SessionProps = {
  lesson: ClientLesson;
  onNewTopic: () => void;
  answer: AnswerViewState;
  isTheater?: boolean;
  onToggleTheater?: () => void;
  readOnly?: boolean;
};

const harness = vi.hoisted(() => ({
  lessonQueue: [] as Array<{ events: Array<{ event: string; data: unknown }>; error?: Error }>,
  followUpQueue: [] as Array<{ events: Array<{ event: string; data: unknown }>; error?: Error }>,
  activeKind: "lesson" as "lesson" | "follow-up",
  lessonCalls: 0,
  followUpCalls: 0,
  sessionProps: null as unknown,
}));

vi.mock("@/lib/client/lesson-stream", () => {
  class LessonHttpError extends Error {
    readonly status: number;
    constructor(status: number, message: string) {
      super(message);
      this.name = "LessonHttpError";
      this.status = status;
    }
  }
  return {
    LessonHttpError,
    postLessonStream: vi.fn(async () => {
      harness.lessonCalls += 1;
      harness.activeKind = "lesson";
      return {} as Response;
    }),
    postFollowUpStream: vi.fn(async () => {
      harness.followUpCalls += 1;
      harness.activeKind = "follow-up";
      return {} as Response;
    }),
    consumeLessonStream: vi.fn(
      async (_response: Response, onEvent: (event: LessonEvent) => void) => {
        const queue = harness.activeKind === "follow-up" ? harness.followUpQueue : harness.lessonQueue;
        const script = queue.length > 1 ? queue.shift() : queue[0];
        if (!script) return;
        for (const event of script.events) onEvent(event as LessonEvent);
        if (script.error) throw script.error;
      },
    ),
  };
});

vi.mock("@/components/SiteHeader", () => ({
  SiteHeader: (props: {
    onHome: () => void;
    onHistory: () => void;
    historyActive?: boolean;
    historyCount?: number;
    children?: React.ReactNode;
  }) => (
    <header data-testid="header">
      <button type="button" onClick={props.onHome}>
        header-home
      </button>
      <button type="button" onClick={props.onHistory} data-active={String(props.historyActive)}>
        header-history
      </button>
      <span data-testid="history-count">{props.historyCount ?? 0}</span>
      {props.children}
    </header>
  ),
}));

vi.mock("@/components/EmptyState", () => ({
  EmptyState: (props: {
    value: string;
    onChange: (value: string) => void;
    onSubmit: () => void;
    onSelectExample: (id: "redis" | "websocket" | "ai-model") => void;
  }) => (
    <div data-testid="empty">
      <span data-testid="empty-draft">{props.value}</span>
      <button type="button" onClick={() => props.onSelectExample("redis")}>
        pick-redis
      </button>
      <button type="button" onClick={() => props.onChange("Generate me")}>
        set-draft
      </button>
      <button type="button" onClick={() => props.onSubmit()}>
        submit-topic
      </button>
    </div>
  ),
}));

vi.mock("@/components/GeneratingView", () => ({
  GeneratingView: (props: { topic: string; onCancel: () => void }) => (
    <div data-testid="generating">
      <span>{props.topic}</span>
      <button type="button" onClick={props.onCancel}>
        cancel-generation
      </button>
    </div>
  ),
}));

vi.mock("@/components/GenerationErrorView", () => ({
  GenerationErrorView: (props: {
    topic: string;
    message: string;
    code?: string;
    retryable?: boolean;
    onRetry: () => void;
    onEdit: () => void;
  }) => (
    <div data-testid="generation-error">
      <span data-testid="error-topic">{props.topic}</span>
      <span data-testid="error-message">{props.message}</span>
      <span data-testid="error-code">{props.code}</span>
      <span data-testid="error-retryable">{String(props.retryable)}</span>
      <button type="button" onClick={props.onRetry}>
        retry-generation
      </button>
      <button type="button" onClick={props.onEdit}>
        edit-topic
      </button>
    </div>
  ),
}));

vi.mock("@/components/HistoryPanel", () => ({
  HistoryPanel: (props: {
    entries: Array<{ id: string; topic: string }>;
    loading?: boolean;
    error?: string | null;
    onSelect: (id: string) => void;
    onClose: () => void;
    onNew: () => void;
  }) => (
    <div data-testid="history">
      <span data-testid="history-loading">{String(Boolean(props.loading))}</span>
      <span data-testid="history-error">{props.error ?? ""}</span>
      {props.entries.map((entry) => (
        <button key={entry.id} type="button" onClick={() => props.onSelect(entry.id)}>
          entry:{entry.topic}
        </button>
      ))}
      <button type="button" onClick={props.onClose}>
        close-history
      </button>
      <button type="button" onClick={props.onNew}>
        new-from-history
      </button>
    </div>
  ),
}));

vi.mock("@/components/PromptForm", () => ({
  PromptForm: (props: {
    value: string;
    onChange: (value: string) => void;
    onSubmit: () => void;
    disabled?: boolean;
  }) => (
    <div data-testid="compact-prompt">
      <span data-testid="prompt-value">{props.value}</span>
      <span data-testid="prompt-disabled">{String(Boolean(props.disabled))}</span>
      <button type="button" onClick={props.onSubmit}>
        compact-submit
      </button>
    </div>
  ),
}));

vi.mock("@/components/theater/PlayerProvider", () => ({
  PlayerProvider: (props: { children: React.ReactNode }) => (
    <div data-testid="provider">{props.children}</div>
  ),
}));

vi.mock("@/components/theater/PlayerClock", () => ({
  PlayerClock: () => null,
}));

vi.mock("@/components/theater/PlayerSession", () => ({
  PlayerSession: (props: SessionProps) => {
    harness.sessionProps = props;
    const { lesson, answer } = props;
    return (
      <div data-testid="session">
        <span data-testid="session-id">{lesson.id}</span>
        <span data-testid="session-topic">{lesson.topic}</span>
        <span data-testid="session-saved">{String(lesson.saved)}</span>
        <span data-testid="session-cached">{String(Boolean(lesson.cached))}</span>
        <span data-testid="session-example">{String(Boolean(lesson.isExample))}</span>
        <span data-testid="session-turns">{lesson.turns.length}</span>
        <span data-testid="session-theater">{String(Boolean(props.isTheater))}</span>
        <span data-testid="answer-streaming">{String(answer.initialStreaming)}</span>
        <span data-testid="answer-error">{answer.initialError ?? ""}</span>
        <span data-testid="followup-pending">{String(answer.followUpPending)}</span>
        <span data-testid="followup-error">{answer.followUpError ?? ""}</span>
        <span data-testid="followup-progress">{answer.followUpProgress ?? ""}</span>
        <button type="button" onClick={() => answer.onFollowUp("Why does it work?")}>
          ask-followup
        </button>
        <button type="button" onClick={answer.onRetryInitialAnswer}>
          retry-initial-answer
        </button>
        <button type="button" onClick={answer.onRetryFollowUp}>
          retry-followup
        </button>
        <button type="button" onClick={() => props.onToggleTheater?.()}>
          toggle-theater
        </button>
      </div>
    );
  },
}));

vi.mock("@/components/theater/FailedDiagramSession", () => ({
  FailedDiagramSession: (props: {
    lesson: { topic: string; turns: unknown[] };
    answer: AnswerViewState;
    onNewTopic: () => void;
    onRetryDiagram: () => void;
  }) => (
    <div data-testid="fallback">
      <span data-testid="fallback-topic">{props.lesson.topic}</span>
      <span data-testid="fallback-turns">{props.lesson.turns.length}</span>
      <button type="button" onClick={() => props.answer.onFollowUp("Ask from fallback")}>
        ask-fallback
      </button>
      <button type="button" onClick={props.onRetryDiagram}>
        retry-diagram
      </button>
      <button type="button" onClick={props.onNewTopic}>
        new-from-fallback
      </button>
    </div>
  ),
}));

import { TheaterApp } from "@/components/TheaterApp";
import { LessonHttpError, postFollowUpStream, postLessonStream } from "@/lib/client/lesson-stream";

const EXAMPLE_LESSON: ClientLesson = {
  id: "example-redis",
  topic: "Example Redis lesson",
  positioned: TINY_POSITIONED,
  turns: [
    {
      id: "example-turn",
      question: null,
      sections: [
        { id: "intro", heading: "Intro", stepIds: ["s1"], body: "Example body" },
      ],
      followUps: [],
    },
  ],
  isExample: true,
  saved: false,
};

const EXAMPLES: ExampleLesson[] = [{ exampleId: "redis", lesson: EXAMPLE_LESSON }];

const TINY_PLAN = [
  { id: "intro", heading: "Queue the job", stepIds: ["s1", "s2"] },
  { id: "work", heading: "Check progress", stepIds: ["s3", "s4"] },
  { id: "wrap-up", heading: "Retry safely", stepIds: ["s5", "s6"] },
];

const ANSWER_SECTIONS = TINY_PLAN.map((section) => ({
  ...section,
  body: `Body for ${section.id}`,
}));

const STORED_LESSON: ClientLesson = {
  id: "11111111-1111-4111-8111-111111111111",
  topic: "Stored topic",
  positioned: TINY_POSITIONED,
  turns: [
    {
      id: "stored-turn",
      question: null,
      sections: ANSWER_SECTIONS,
      followUps: ["Stored follow-up?"],
    },
  ],
  saved: true,
};

function ev<K extends LessonEvent["event"]>(
  event: K,
  data: Extract<LessonEvent, { event: K }>["data"],
): LessonEvent {
  return { event, data } as LessonEvent;
}

function successScript(lessonId: string, options: { cached?: boolean; saved?: boolean } = {}): StreamScript {
  return {
    events: [
      ev("meta", { lessonId, cached: options.cached ?? false }),
      ev("progress", { stage: "planning", message: "Planning the explanation" }),
      ev("scene-ready", { lessonId, scene: TINY_SCENE, positioned: TINY_POSITIONED }),
      ev("answer-plan", { turnIndex: 0, sections: TINY_PLAN }),
      ev("answer-delta", { turnIndex: 0, sectionId: "intro", delta: "Streaming intro" }),
      ev("answer-done", { turnIndex: 0, followUps: ["What next?"], sections: ANSWER_SECTIONS }),
      ev("done", {
        lessonId,
        saved: options.saved ?? true,
        cached: options.cached ?? false,
        diagramFailed: false,
      }),
    ],
  };
}

function followUpScript(lessonId: string, options: { saved?: boolean } = {}): StreamScript {
  return {
    events: [
      ev("meta", { lessonId, cached: false }),
      ev("progress", { stage: "answering", message: "Writing the follow-up answer" }),
      ev("scene-ready", { lessonId, scene: TINY_SCENE, positioned: TINY_POSITIONED }),
      ev("answer-plan", {
        turnIndex: 1,
        sections: [{ id: "retry", heading: "Retry", stepIds: ["s5"] }],
      }),
      ev("answer-delta", { turnIndex: 1, sectionId: "retry", delta: "Delayed retry" }),
      ev("answer-done", {
        turnIndex: 1,
        followUps: [],
        sections: [{ id: "retry", heading: "Retry", stepIds: ["s5"], body: "Delayed retry" }],
      }),
      ev("done", { lessonId, saved: options.saved ?? true, diagramFailed: false }),
    ],
  };
}

type MockFetch = ReturnType<typeof vi.fn>;

let historyResponses: Array<{ status: number; body: unknown }> = [];
let lessonResponses: Record<string, { status: number; body: unknown }> = {};
let fetchMock: MockFetch;
let historyCalls = 0;

function installFetch() {
  historyCalls = 0;
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "/api/history") {
      historyCalls += 1;
      const next = historyResponses.length > 1 ? historyResponses.shift()! : historyResponses[0];
      const status = next?.status ?? 200;
      return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => next?.body ?? { entries: [] },
      } as unknown as Response;
    }
    if (url.startsWith("/api/lessons/") && (!init?.method || init.method === "GET")) {
      const id = decodeURIComponent(url.slice("/api/lessons/".length));
      const next = lessonResponses[id] ?? {
        status: 404,
        body: { error: { code: "not_found", message: "This lesson was not found." } },
      };
      return {
        ok: next.status >= 200 && next.status < 300,
        status: next.status,
        json: async () => next.body,
      } as unknown as Response;
    }
    return {
      ok: false,
      status: 404,
      json: async () => ({ error: { message: "Unexpected fetch" } }),
    } as unknown as Response;
  });
  vi.stubGlobal("fetch", fetchMock);
}

function sessionProps(): SessionProps {
  return harness.sessionProps as SessionProps;
}

function submitTopic() {
  fireEvent.click(screen.getByText("set-draft"));
  fireEvent.click(screen.getByText("submit-topic"));
}

beforeEach(() => {
  harness.lessonQueue = [];
  harness.followUpQueue = [];
  harness.activeKind = "lesson";
  harness.lessonCalls = 0;
  harness.followUpCalls = 0;
  harness.sessionProps = null;
  historyResponses = [{ status: 200, body: { entries: [] } }];
  lessonResponses = {};
  vi.stubGlobal("scrollTo", vi.fn());
  installFetch();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("TheaterApp history and navigation", () => {
  it("loads history on mount, reopens a saved lesson, and closes history back to the player", async () => {
    historyResponses = [
      {
        status: 200,
        body: {
          entries: [
            {
              id: STORED_LESSON.id,
              topic: "Stored topic",
              title: "Stored title",
              template: "architecture",
              stepCount: 6,
              updatedAt: new Date().toISOString(),
              shareId: null,
            },
          ],
        },
      },
    ];
    lessonResponses[STORED_LESSON.id] = { status: 200, body: { lesson: STORED_LESSON } };

    render(<TheaterApp examples={EXAMPLES} />);
    await waitFor(() => expect(screen.getByTestId("history-count")).toHaveTextContent("1"));

    fireEvent.click(screen.getByText("header-history"));
    expect(screen.getByTestId("history")).toBeInTheDocument();
    expect(screen.getByTestId("history-loading")).toHaveTextContent("true");
    fireEvent.click(screen.getByText("entry:Stored topic"));

    await waitFor(() => expect(screen.getByTestId("session-topic")).toHaveTextContent("Stored topic"));
    expect(screen.getByTestId("session-id")).toHaveTextContent(STORED_LESSON.id);
    expect(screen.getByTestId("session-saved")).toHaveTextContent("true");
    expect(screen.getByTestId("session-turns")).toHaveTextContent("1");
    expect(screen.getByTestId("prompt-value")).toHaveTextContent("Stored topic");
    await waitFor(() => expect(screen.getByTestId("history-count")).toHaveTextContent("1"));

    // Opening history from the player and closing it returns to the same lesson.
    fireEvent.click(screen.getByText("header-history"));
    fireEvent.click(screen.getByText("close-history"));
    expect(screen.getByTestId("session-topic")).toHaveTextContent("Stored topic");

    // "New lesson" in history clears the active lesson.
    fireEvent.click(screen.getByText("header-history"));
    fireEvent.click(screen.getByText("new-from-history"));
    expect(screen.getByTestId("empty")).toBeInTheDocument();
    expect(screen.queryByTestId("session")).not.toBeInTheDocument();
  });

  it("shows history fetch errors and keeps existing views reachable via close", async () => {
    historyResponses = [
      {
        status: 500,
        body: { error: { message: "Could not load your history right now." } },
      },
    ];
    render(<TheaterApp examples={EXAMPLES} />);
    await waitFor(() => expect(screen.getByTestId("history-count")).toHaveTextContent("0"));

    // Opening history from an error view: close should return to that error view.
    harness.lessonQueue = [
      {
        events: [
          ev("meta", { lessonId: "err-1", cached: false }),
          ev("error", {
            scope: "generation",
            code: "upstream",
            message: "Provider failed",
            retryable: true,
          }),
          ev("done", { lessonId: "err-1", saved: false }),
        ],
      },
    ];
    submitTopic();
    expect(screen.getByTestId("generating")).toBeInTheDocument();
    fireEvent.click(screen.getByText("cancel-generation"));
    expect(screen.getByTestId("empty")).toBeInTheDocument();

    fireEvent.click(screen.getByText("header-history"));
    await waitFor(() =>
      expect(screen.getByTestId("history-error")).toHaveTextContent(
        "Could not load your history right now.",
      ),
    );
    fireEvent.click(screen.getByText("close-history"));
    expect(screen.getByTestId("empty")).toBeInTheDocument();
  });

  it("shows an error when reopening a history entry fails, then retries successfully", async () => {
    historyResponses = [
      {
        status: 200,
        body: {
          entries: [
            {
              id: STORED_LESSON.id,
              topic: "Stored topic",
              title: "Stored title",
              template: "architecture",
              stepCount: 6,
              updatedAt: new Date().toISOString(),
              shareId: null,
            },
          ],
        },
      },
    ];
    lessonResponses[STORED_LESSON.id] = {
      status: 404,
      body: { error: { message: "This lesson was not found." } },
    };

    render(<TheaterApp examples={EXAMPLES} />);
    await waitFor(() => expect(screen.getByTestId("history-count")).toHaveTextContent("1"));
    fireEvent.click(screen.getByText("header-history"));
    fireEvent.click(screen.getByText("entry:Stored topic"));
    await waitFor(() =>
      expect(screen.getByTestId("history-error")).toHaveTextContent("This lesson was not found."),
    );
    expect(screen.queryByTestId("session")).not.toBeInTheDocument();

    // Generic failure (non-JSON response) falls back to the friendly message.
    lessonResponses[STORED_LESSON.id] = {
      status: 200,
      body: { lesson: STORED_LESSON },
    };
    fetchMock.mockImplementationOnce(async () => ({
      ok: false,
      status: 500,
      json: async () => {
        throw new Error("not json");
      },
    }));
    fireEvent.click(screen.getByText("entry:Stored topic"));
    await waitFor(() =>
      expect(screen.getByTestId("history-error")).toHaveTextContent(
        "Could not open that lesson right now.",
      ),
    );

    // Network failure surfaces its message too.
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(screen.getByText("entry:Stored topic"));
    await waitFor(() =>
      expect(screen.getByTestId("history-error")).toHaveTextContent(
        "Could not open that lesson right now.",
      ),
    );

    fireEvent.click(screen.getByText("entry:Stored topic"));
    await waitFor(() => expect(screen.getByTestId("session-topic")).toHaveTextContent("Stored topic"));
  });

  it("plays examples, returns home from the header, and closes history to the previous mode", async () => {
    render(<TheaterApp examples={EXAMPLES} />);

    fireEvent.click(screen.getByText("pick-redis"));
    expect(screen.getByTestId("session-topic")).toHaveTextContent("Example Redis lesson");
    expect(screen.getByTestId("session-example")).toHaveTextContent("true");
    expect(screen.getByTestId("prompt-value")).toHaveTextContent("Example Redis lesson");

    // Theater toggle flows through PlayerSession props.
    fireEvent.click(screen.getByText("toggle-theater"));
    expect(screen.getByTestId("session-theater")).toHaveTextContent("true");

    // Header history from the player, then close: returns to playing.
    fireEvent.click(screen.getByText("header-history"));
    expect(screen.getByTestId("history")).toBeInTheDocument();
    fireEvent.click(screen.getByText("close-history"));
    expect(screen.getByTestId("session-topic")).toHaveTextContent("Example Redis lesson");
    expect(screen.getByTestId("session-theater")).toHaveTextContent("false");

    fireEvent.click(screen.getByText("header-home"));
    expect(screen.getByTestId("empty")).toBeInTheDocument();
    expect(screen.queryByTestId("session")).not.toBeInTheDocument();

    // Unknown example ids are ignored by selectExample.
    fireEvent.click(screen.getByText("pick-redis"));
    expect(screen.getByTestId("session")).toBeInTheDocument();
  });

  it("refreshes history when a generation starts after a previous history view", async () => {
    render(<TheaterApp examples={EXAMPLES} />);
    fireEvent.click(screen.getByText("header-history"));
    const before = historyCalls;
    harness.lessonQueue = [
      {
        events: [
          ev("meta", { lessonId: "gen-cache", cached: true }),
          ev("scene-ready", { lessonId: "gen-cache", scene: TINY_SCENE, positioned: TINY_POSITIONED }),
          ev("answer-plan", { turnIndex: 0, sections: TINY_PLAN }),
          ev("answer-done", { turnIndex: 0, followUps: [], sections: ANSWER_SECTIONS }),
          ev("done", { lessonId: "gen-cache", saved: true, cached: true, diagramFailed: false }),
        ],
      },
    ];
    fireEvent.click(screen.getByText("header-home"));
    submitTopic();
    await waitFor(() => expect(screen.getByTestId("session-cached")).toHaveTextContent("true"));
    await waitFor(() => expect(historyCalls).toBeGreaterThan(before));
    expect(screen.getByTestId("session-id")).toHaveTextContent("gen-cache");
  });
});

describe("TheaterApp generation streaming", () => {
  it("streams a full lesson, updates answer state, and refreshes history on done", async () => {
    harness.lessonQueue = [successScript("gen-1")];
    render(<TheaterApp examples={EXAMPLES} />);

    submitTopic();
    expect(screen.getByTestId("generating")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("session")).toBeInTheDocument());

    expect(screen.getByTestId("session-id")).toHaveTextContent("gen-1");
    expect(screen.getByTestId("session-topic")).toHaveTextContent("Generate me");
    expect(screen.getByTestId("session-saved")).toHaveTextContent("true");
    expect(screen.getByTestId("session-turns")).toHaveTextContent("1");
    expect(screen.getByTestId("session-cached")).toHaveTextContent("false");
    expect(screen.getByTestId("answer-streaming")).toHaveTextContent("false");
    expect(screen.getByTestId("prompt-disabled")).toHaveTextContent("false");
    expect(sessionProps().answer.initialError).toBeNull();
    await waitFor(() => expect(historyCalls).toBeGreaterThanOrEqual(2));
    expect(sessionProps().lesson.turns[0].sections).toHaveLength(3);
  });

  it("does not refresh history when the lesson was not saved", async () => {
    harness.lessonQueue = [successScript("gen-unsaved", { saved: false })];
    render(<TheaterApp examples={EXAMPLES} />);
    submitTopic();
    await waitFor(() => expect(screen.getByTestId("session")).toBeInTheDocument());
    await waitFor(() => expect(screen.getByTestId("session-saved")).toHaveTextContent("false"));
    // Only the mount fetch (plus any history version bumps) happened; no extra on unsaved done.
    expect(historyCalls).toBe(1);
  });

  it("handles a provider error event, retries, and edits the failed topic", async () => {
    harness.lessonQueue = [
      {
        events: [
          ev("meta", { lessonId: "err-1", cached: false }),
          ev("progress", { stage: "building", message: "Building", attempt: 1 }),
          ev("error", {
            scope: "generation",
            code: "rate_limit",
            message: "The AI provider is busy.",
            retryable: true,
          }),
          ev("done", { lessonId: "err-1", saved: false }),
        ],
      },
      successScript("gen-after-retry"),
    ];
    render(<TheaterApp examples={EXAMPLES} />);
    submitTopic();

    await waitFor(() => expect(screen.getByTestId("generation-error")).toBeInTheDocument());
    expect(screen.getByTestId("error-message")).toHaveTextContent("The AI provider is busy.");
    expect(screen.getByTestId("error-code")).toHaveTextContent("rate_limit");
    expect(screen.getByTestId("error-retryable")).toHaveTextContent("true");
    expect(screen.getByTestId("error-topic")).toHaveTextContent("Generate me");

    fireEvent.click(screen.getByText("retry-generation"));
    await waitFor(() => expect(screen.getByTestId("session-id")).toHaveTextContent("gen-after-retry"));

    // A second failure can be edited back into the empty prompt.
    harness.lessonQueue = [
      {
        events: [
          ev("meta", { lessonId: "err-2", cached: false }),
          ev("error", {
            scope: "generation",
            code: "config",
            message: "Not configured",
            retryable: false,
          }),
          ev("done", { lessonId: "err-2", saved: false }),
        ],
      },
    ];
    fireEvent.click(screen.getByText("compact-submit"));
    await waitFor(() => expect(screen.getByTestId("generation-error")).toBeInTheDocument());
    fireEvent.click(screen.getByText("edit-topic"));
    expect(screen.getByTestId("empty")).toBeInTheDocument();
    expect(screen.getByTestId("empty-draft")).toHaveTextContent("Generate me");
  });

  it("handles HTTP and network errors from the lesson stream", async () => {
    render(<TheaterApp examples={EXAMPLES} />);
    vi.mocked(postLessonStream).mockRejectedValueOnce(new LessonHttpError(429, "Slow down"));
    submitTopic();
    await waitFor(() => expect(screen.getByTestId("generation-error")).toBeInTheDocument());
    expect(screen.getByTestId("error-message")).toHaveTextContent("Slow down");
    expect(screen.getByTestId("error-code")).toHaveTextContent("request_failed");
    expect(screen.getByTestId("error-retryable")).toHaveTextContent("true");

    vi.mocked(postLessonStream).mockRejectedValueOnce(new Error("socket hang up"));
    fireEvent.click(screen.getByText("retry-generation"));
    await waitFor(() =>
      expect(screen.getByTestId("error-message")).toHaveTextContent(
        "Could not reach the server. Check your connection and try again.",
      ),
    );
    expect(screen.getByTestId("error-code")).toHaveTextContent("network");

    // A stream that ends before any scene or error produces an actionable error.
    harness.lessonQueue = [
      { events: [ev("meta", { lessonId: "empty-stream", cached: false })] },
    ];
    fireEvent.click(screen.getByText("retry-generation"));
    await waitFor(() =>
      expect(screen.getByTestId("error-message")).toHaveTextContent(
        "The scene stream ended before a diagram was ready. Please try again.",
      ),
    );
    expect(screen.getByTestId("error-code")).toHaveTextContent("empty_stream");
  });

  it("streams a written-only fallback when the diagram fails, and retries the diagram", async () => {
    harness.lessonQueue = [
      {
        events: [
          ev("meta", { lessonId: "fallback-1", cached: false }),
          ev("diagram-error", { message: "The scene did not pass validation. No diagram was shown." }),
          ev("progress", { stage: "answering", message: "Writing the written answer instead" }),
          ev("answer-plan", {
            turnIndex: 0,
            sections: [{ id: "answer", heading: "Answer", stepIds: [] }],
          }),
          ev("answer-delta", { turnIndex: 0, sectionId: "answer", delta: "Written only." }),
          ev("answer-done", {
            turnIndex: 0,
            followUps: [],
            sections: [{ id: "answer", heading: "Answer", stepIds: [], body: "Written only." }],
          }),
          ev("done", { lessonId: "fallback-1", saved: false, diagramFailed: true }),
        ],
      },
      successScript("gen-after-diagram-retry"),
    ];
    render(<TheaterApp examples={EXAMPLES} />);
    submitTopic();

    await waitFor(() => expect(screen.getByTestId("fallback")).toBeInTheDocument());
    expect(screen.getByTestId("fallback-topic")).toHaveTextContent("Generate me");
    await waitFor(() => expect(screen.getByTestId("fallback-turns")).toHaveTextContent("1"));

    // History opened from the fallback view returns there when closed.
    fireEvent.click(screen.getByText("header-history"));
    fireEvent.click(screen.getByText("close-history"));
    expect(screen.getByTestId("fallback")).toBeInTheDocument();

    // Retrying the diagram from the fallback view runs a fresh generation.
    fireEvent.click(screen.getByText("retry-diagram"));
    await waitFor(() => expect(screen.getByTestId("session-id")).toHaveTextContent("gen-after-diagram-retry"));

    // Starting over from the fallback view clears it.
    harness.lessonQueue = [
      {
        events: [
          ev("meta", { lessonId: "fallback-2", cached: false }),
          ev("diagram-error", { message: "Still broken" }),
          ev("answer-plan", { turnIndex: 0, sections: [{ id: "answer", heading: "Answer", stepIds: [] }] }),
          ev("answer-done", {
            turnIndex: 0,
            followUps: [],
            sections: [{ id: "answer", heading: "Answer", stepIds: [], body: "Still written." }],
          }),
          ev("done", { lessonId: "fallback-2", saved: false, diagramFailed: true }),
        ],
      },
    ];
    fireEvent.click(screen.getByText("compact-submit"));
    await waitFor(() => expect(screen.getByTestId("fallback")).toBeInTheDocument());
    fireEvent.click(screen.getByText("new-from-fallback"));
    expect(screen.getByTestId("empty")).toBeInTheDocument();
  });

  it("shows an answer-scoped failure without dropping the scene and retries the initial answer", async () => {
    harness.lessonQueue = [
      {
        events: [
          ev("meta", { lessonId: "answer-fail", cached: false }),
          ev("scene-ready", {
            lessonId: "answer-fail",
            scene: TINY_SCENE,
            positioned: TINY_POSITIONED,
          }),
          ev("answer-plan", { turnIndex: 0, sections: TINY_PLAN }),
          ev("error", {
            scope: "answer",
            message: "The written answer failed.",
            code: "upstream",
            retryable: true,
          }),
          ev("done", { lessonId: "answer-fail", saved: false, diagramFailed: false }),
        ],
      },
      successScript("gen-answer-retry"),
    ];
    render(<TheaterApp examples={EXAMPLES} />);
    submitTopic();
    await waitFor(() => expect(screen.getByTestId("session")).toBeInTheDocument());
    await waitFor(() =>
      expect(screen.getByTestId("answer-error")).toHaveTextContent("The written answer failed."),
    );
    expect(screen.getByTestId("session-saved")).toHaveTextContent("false");

    fireEvent.click(screen.getByText("retry-initial-answer"));
    await waitFor(() => expect(screen.getByTestId("session-id")).toHaveTextContent("gen-answer-retry"));
    expect(screen.getByTestId("answer-error")).toHaveTextContent("");
  });

  it("reports an answer stream that ends before completion", async () => {
    harness.lessonQueue = [
      {
        events: [
          ev("meta", { lessonId: "cut-answer", cached: false }),
          ev("scene-ready", { lessonId: "cut-answer", scene: TINY_SCENE, positioned: TINY_POSITIONED }),
          ev("answer-plan", { turnIndex: 0, sections: TINY_PLAN }),
          ev("answer-delta", { turnIndex: 0, sectionId: "intro", delta: "Half" }),
        ],
      },
    ];
    render(<TheaterApp examples={EXAMPLES} />);
    submitTopic();
    await waitFor(() =>
      expect(screen.getByTestId("answer-error")).toHaveTextContent(
        "The answer stream ended before it finished. Please try again.",
      ),
    );
    expect(screen.getByTestId("answer-streaming")).toHaveTextContent("false");
  });

  it("handles a stream exception after the scene was already received", async () => {
    harness.lessonQueue = [
      {
        events: [
          ev("meta", { lessonId: "mid-throw", cached: false }),
          ev("scene-ready", { lessonId: "mid-throw", scene: TINY_SCENE, positioned: TINY_POSITIONED }),
          ev("answer-plan", { turnIndex: 0, sections: TINY_PLAN }),
        ],
        error: new Error("connection reset"),
      },
    ];
    render(<TheaterApp examples={EXAMPLES} />);
    submitTopic();
    await waitFor(() =>
      expect(screen.getByTestId("answer-error")).toHaveTextContent(
        "Could not reach the server. Check your connection and try again.",
      ),
    );
    expect(screen.getByTestId("session")).toBeInTheDocument();
  });
});

describe("TheaterApp follow-ups", () => {
  it("streams a follow-up, updates the scene, and handles failures and retries", async () => {
    harness.lessonQueue = [successScript("gen-follow", { saved: true })];
    render(<TheaterApp examples={EXAMPLES} />);
    submitTopic();
    await waitFor(() => expect(screen.getByTestId("session-turns")).toHaveTextContent("1"));

    harness.followUpQueue = [followUpScript("gen-follow")];
    fireEvent.click(screen.getByText("ask-followup"));
    await waitFor(() => expect(screen.getByTestId("session-turns")).toHaveTextContent("2"));
    expect(screen.getByTestId("followup-pending")).toHaveTextContent("false");
    expect(screen.getByTestId("followup-error")).toHaveTextContent("");
    expect(sessionProps().lesson.turns[1].question).toBe("Why does it work?");

    // Answer-scope error removes the incomplete turn and shows Try again state.
    harness.followUpQueue = [
      {
        events: [
          ev("meta", { lessonId: "gen-follow", cached: false }),
          ev("answer-plan", {
            turnIndex: 2,
            sections: [{ id: "retry", heading: "Retry", stepIds: ["s5"] }],
          }),
          ev("error", {
            scope: "answer",
            message: "The follow-up failed.",
            code: "rate_limit",
            retryable: true,
          }),
          ev("done", { lessonId: "gen-follow", saved: false }),
        ],
      },
      followUpScript("gen-follow"),
    ];
    fireEvent.click(screen.getByText("ask-followup"));
    await waitFor(() =>
      expect(screen.getByTestId("followup-error")).toHaveTextContent("The follow-up failed."),
    );
    expect(screen.getByTestId("session-turns")).toHaveTextContent("2");
    // Retrying reuses the last question against the same queue tail.
    fireEvent.click(screen.getByText("retry-followup"));
    await waitFor(() => expect(screen.getByTestId("followup-error")).toHaveTextContent(""));
    expect(screen.getByTestId("session-turns")).toHaveTextContent("2");
  });

  it("reports incomplete follow-up streams and HTTP/network failures", async () => {
    harness.lessonQueue = [successScript("gen-follow-2", { saved: true })];
    render(<TheaterApp examples={EXAMPLES} />);
    submitTopic();
    await waitFor(() => expect(screen.getByTestId("session")).toBeInTheDocument());

    harness.followUpQueue = [
      {
        events: [
          ev("meta", { lessonId: "gen-follow-2", cached: false }),
          ev("answer-plan", {
            turnIndex: 1,
            sections: [{ id: "retry", heading: "Retry", stepIds: ["s5"] }],
          }),
          ev("answer-delta", { turnIndex: 1, sectionId: "retry", delta: "Partial" }),
        ],
      },
    ];
    fireEvent.click(screen.getByText("ask-followup"));
    await waitFor(() =>
      expect(screen.getByTestId("followup-error")).toHaveTextContent(
        "The follow-up stream ended before the answer finished. Please try again.",
      ),
    );
    expect(screen.getByTestId("session-turns")).toHaveTextContent("1");

    vi.mocked(postFollowUpStream).mockRejectedValueOnce(new LessonHttpError(404, "Lesson gone"));
    fireEvent.click(screen.getByText("ask-followup"));
    await waitFor(() =>
      expect(screen.getByTestId("followup-error")).toHaveTextContent("Lesson gone"),
    );
    expect(screen.getByTestId("session-turns")).toHaveTextContent("1");

    vi.mocked(postFollowUpStream).mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(screen.getByText("retry-followup"));
    await waitFor(() =>
      expect(screen.getByTestId("followup-error")).toHaveTextContent(
        "Could not reach the server. Check your connection and try again.",
      ),
    );
  });

  it("turns an example into a derived saved lesson after a successful follow-up", async () => {
    render(<TheaterApp examples={EXAMPLES} />);
    fireEvent.click(screen.getByText("pick-redis"));
    expect(screen.getByTestId("session-id")).toHaveTextContent("example-redis");

    harness.followUpQueue = [followUpScript("11111111-2222-4222-8222-222222222222")];
    fireEvent.click(screen.getByText("ask-followup"));
    await waitFor(() =>
      expect(screen.getByTestId("session-id")).toHaveTextContent(
        "11111111-2222-4222-8222-222222222222",
      ),
    );
    expect(screen.getByTestId("session-example")).toHaveTextContent("false");
    expect(screen.getByTestId("session-saved")).toHaveTextContent("true");
    expect(screen.getByTestId("session-turns")).toHaveTextContent("2");
    expect(sessionProps().lesson.isExample).toBe(false);
  });
});
