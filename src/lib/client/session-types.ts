export type AnswerViewState = {
  initialStreaming: boolean;
  initialError: string | null;
  followUpPending: boolean;
  followUpError: string | null;
  followUpProgress: string | null;
  lastFollowUpQuestion: string | null;
  streamingTurnIndex: number | null;
  onFollowUp: (question: string) => void;
  onRetryInitialAnswer: () => void;
  onRetryFollowUp: () => void;
};

export type ShareState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "copied"; url: string }
  | { status: "error"; message: string };

export type GenerationErrorState = {
  topic: string;
  message: string;
  code?: string;
  retryable: boolean;
};
