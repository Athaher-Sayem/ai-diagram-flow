import type { ClientLesson } from "@/lib/lessons/types";
import { errorMessageFromResponse, LessonHttpError } from "./lesson-stream";

export type HistoryEntry = {
  id: string;
  topic: string;
  title: string;
  template: string;
  stepCount: number;
  chapterCount: number;
  updatedAt: string;
  shareId: string | null;
};

async function ensureOk(response: Response): Promise<void> {
  if (response.ok) return;
  throw new LessonHttpError(response.status, await errorMessageFromResponse(response));
}

export async function fetchHistory(): Promise<HistoryEntry[]> {
  const response = await fetch("/api/history", { cache: "no-store" });
  await ensureOk(response);
  const data = (await response.json().catch(() => null)) as { entries?: HistoryEntry[] } | null;
  return data?.entries ?? [];
}

export async function fetchLesson(id: string): Promise<ClientLesson> {
  const response = await fetch(`/api/lessons/${encodeURIComponent(id)}`, { cache: "no-store" });
  await ensureOk(response);
  const data = (await response.json().catch(() => null)) as { lesson?: ClientLesson } | null;
  if (!data?.lesson) {
    throw new LessonHttpError(response.status, "Could not load that lesson right now.");
  }
  return data.lesson;
}

export async function deleteLesson(id: string): Promise<void> {
  const response = await fetch(`/api/lessons/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  await ensureOk(response);
}

export async function shareLesson(id: string): Promise<{ shareId: string; path: string }> {
  const response = await fetch(`/api/lessons/${encodeURIComponent(id)}/share`, {
    method: "POST",
  });
  await ensureOk(response);
  const data = (await response.json().catch(() => null)) as
    | { shareId?: string; path?: string }
    | null;
  if (!data?.shareId || !data?.path) {
    throw new LessonHttpError(response.status, "Could not create a share link right now.");
  }
  return { shareId: data.shareId, path: data.path };
}

export async function revokeShare(id: string): Promise<void> {
  const response = await fetch(`/api/lessons/${encodeURIComponent(id)}/share`, {
    method: "DELETE",
  });
  await ensureOk(response);
}
