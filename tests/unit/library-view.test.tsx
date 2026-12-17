import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LibraryView } from "@/components/library/LibraryView";
import type { HistoryEntry } from "@/lib/client/api";

const apiMocks = vi.hoisted(() => ({
  fetchHistory: vi.fn(),
  deleteLesson: vi.fn(),
  shareLesson: vi.fn(),
  revokeShare: vi.fn(),
}));

vi.mock("@/lib/client/api", () => ({
  fetchHistory: apiMocks.fetchHistory,
  deleteLesson: apiMocks.deleteLesson,
  shareLesson: apiMocks.shareLesson,
  revokeShare: apiMocks.revokeShare,
}));

function entry(overrides: Partial<HistoryEntry> = {}): HistoryEntry {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    topic: "How caching works",
    title: "How Caching Works",
    template: "architecture",
    stepCount: 6,
    chapterCount: 4,
    updatedAt: new Date().toISOString(),
    shareId: null,
    ...overrides,
  };
}

let clipboardWrite: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  clipboardWrite = vi.fn(async () => undefined);
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: clipboardWrite },
    configurable: true,
  });
  apiMocks.fetchHistory.mockResolvedValue([]);
  apiMocks.deleteLesson.mockResolvedValue(undefined);
  apiMocks.revokeShare.mockResolvedValue(undefined);
  apiMocks.shareLesson.mockResolvedValue({ shareId: "newshare1234", path: "/s/newshare1234" });
});

describe("LibraryView", () => {
  it("shows loading then renders saved lesson cards with metadata", async () => {
    apiMocks.fetchHistory.mockResolvedValue([
      entry({ shareId: "share1234567" }),
      entry({
        id: "22222222-2222-4222-8222-222222222222",
        title: "Second lesson",
        template: "loop",
        stepCount: 9,
        chapterCount: 0,
        updatedAt: "2026-01-01T00:00:00.000Z",
      }),
    ]);
    render(<LibraryView />);
    expect(screen.getByTestId("library-loading")).toHaveTextContent("Loading your library…");
    await waitFor(() => expect(screen.getAllByTestId("library-card")).toHaveLength(2));
    const cards = screen.getAllByTestId("library-card");
    expect(within(cards[0]).getByText("How Caching Works")).toBeInTheDocument();
    expect(within(cards[0]).getByText("4 chapters")).toBeInTheDocument();
    expect(within(cards[0]).getByText("6 steps")).toBeInTheDocument();
    expect(within(cards[0]).getByText("/s/share1234567")).toBeInTheDocument();
    expect(within(cards[1]).getByText("9 steps")).toBeInTheDocument();
    expect(within(cards[1]).queryByText(/chapters/)).not.toBeInTheDocument();
    expect(within(cards[0]).getByRole("link", { name: /Open lesson: How Caching Works/ })).toHaveAttribute(
      "href",
      "/lessons/11111111-1111-4111-8111-111111111111",
    );
  });

  it("shows the empty state with a link to start a lesson", async () => {
    render(<LibraryView />);
    await waitFor(() => expect(screen.getByTestId("library-empty")).toBeInTheDocument());
    expect(screen.getByText("No saved lessons yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start with a topic" })).toHaveAttribute("href", "/");
  });

  it("copies an existing share link and creates one when missing", async () => {
    const existing = entry({ shareId: "share1234567" });
    const fresh = entry({
      id: "22222222-2222-4222-8222-222222222222",
      title: "Fresh lesson",
    });
    apiMocks.fetchHistory.mockResolvedValue([existing, fresh]);
    render(<LibraryView />);
    await waitFor(() => expect(screen.getAllByTestId("library-card")).toHaveLength(2));

    fireEvent.click(screen.getByRole("button", { name: /Copy link for How Caching Works/ }));
    await waitFor(() => expect(clipboardWrite).toHaveBeenCalledTimes(1));
    expect(clipboardWrite).toHaveBeenCalledWith(
      `${window.location.origin}/s/share1234567`,
    );
    expect(apiMocks.shareLesson).not.toHaveBeenCalled();
    expect(screen.getByTestId("library-status")).toHaveTextContent(
      `${window.location.origin}/s/share1234567`,
    );

    fireEvent.click(screen.getByRole("button", { name: /Create share link for Fresh lesson/ }));
    await waitFor(() => expect(apiMocks.shareLesson).toHaveBeenCalledWith(fresh.id));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Copy link for Fresh lesson/ })).toBeInTheDocument(),
    );
    expect(screen.getByText("/s/newshare1234")).toBeInTheDocument();
    expect(clipboardWrite).toHaveBeenLastCalledWith(`${window.location.origin}/s/newshare1234`);
  });

  it("revokes a share link and deletes after inline confirm", async () => {
    const existing = entry({ shareId: "share1234567" });
    const second = entry({
      id: "22222222-2222-4222-8222-222222222222",
      title: "Second lesson",
    });
    apiMocks.fetchHistory.mockResolvedValue([existing, second]);
    render(<LibraryView />);
    await waitFor(() => expect(screen.getAllByTestId("library-card")).toHaveLength(2));

    fireEvent.click(screen.getByRole("button", { name: /Revoke link for How Caching Works/ }));
    await waitFor(() => expect(apiMocks.revokeShare).toHaveBeenCalledWith(existing.id));
    await waitFor(() =>
      expect(screen.queryByText("/s/share1234567")).not.toBeInTheDocument(),
    );
    expect(screen.getByTestId("library-status")).toHaveTextContent("Share link revoked");
    expect(screen.getByRole("button", { name: /Create share link for How Caching Works/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Delete lesson Second lesson/ }));
    expect(apiMocks.deleteLesson).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Confirm delete Second lesson/ }));
    await waitFor(() => expect(apiMocks.deleteLesson).toHaveBeenCalledWith(second.id));
    await waitFor(() => expect(screen.getAllByTestId("library-card")).toHaveLength(1));
    expect(screen.getByTestId("library-status")).toHaveTextContent('Deleted "Second lesson"');

    // Cancel dismisses the inline confirmation without deleting.
    fireEvent.click(screen.getByRole("button", { name: /Delete lesson How Caching Works/ }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("button", { name: /Confirm delete/ })).not.toBeInTheDocument();
    expect(screen.getAllByTestId("library-card")).toHaveLength(1);
  });

  it("shows errors with a retry that reloads the library", async () => {
    apiMocks.fetchHistory
      .mockRejectedValueOnce(new Error("Could not load your library right now."))
      .mockResolvedValueOnce([entry()]);
    render(<LibraryView />);
    await waitFor(() => expect(screen.getByTestId("library-error")).toBeInTheDocument());
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load your library right now.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getAllByTestId("library-card")).toHaveLength(1));
    expect(apiMocks.fetchHistory).toHaveBeenCalledTimes(2);
  });

  it("surfaces action failures as alerts without removing the card", async () => {
    apiMocks.fetchHistory.mockResolvedValue([entry()]);
    apiMocks.shareLesson.mockRejectedValueOnce(new Error("Could not create a share link right now."));
    render(<LibraryView />);
    await waitFor(() => expect(screen.getByTestId("library-card")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /Create share link for How Caching Works/ }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("Could not create a share link right now."),
    );
    expect(screen.getByTestId("library-card")).toBeInTheDocument();
  });
});
