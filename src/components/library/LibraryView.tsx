"use client";

import Link from "next/link";
import { ArrowRight, Clock, History, Plus, Share2, Trash2, Unlink } from "lucide-react";
import { useEffect, useState } from "react";
import {
  deleteLesson,
  fetchHistory,
  revokeShare,
  shareLesson,
  type HistoryEntry,
} from "@/lib/client/api";
import { formatRelativeTime } from "@/lib/client/time";

type ActionStatus = { tone: "ok" | "error"; message: string; id?: string } | null;

/** Visitor library: saved lessons with open, share/revoke and delete actions. */
export function LibraryView() {
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [status, setStatus] = useState<ActionStatus>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    fetchHistory()
      .then((list) => {
        if (!alive) return;
        setEntries(list);
        setError(null);
      })
      .catch((caught: unknown) => {
        if (!alive) return;
        setError(
          caught instanceof Error
            ? caught.message
            : "Could not load your library right now. Please try again.",
        );
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [reloadKey]);

  function retryLoad() {
    setLoading(true);
    setError(null);
    setReloadKey((value) => value + 1);
  }

  async function handleShare(entry: HistoryEntry) {
    if (busyId) return;
    setBusyId(entry.id);
    setStatus(null);
    try {
      let shareId = entry.shareId;
      let path = shareId ? `/s/${shareId}` : "";
      if (!shareId) {
        const created = await shareLesson(entry.id);
        shareId = created.shareId;
        path = created.path;
        setEntries((previous) =>
          previous.map((item) =>
            item.id === entry.id ? { ...item, shareId: created.shareId } : item,
          ),
        );
      }
      const url = `${window.location.origin}${path}`;
      try {
        await navigator.clipboard?.writeText(url);
      } catch {
        // Clipboard permission can be denied; the URL is shown in the status line.
      }
      setStatus({ tone: "ok", id: entry.id, message: `Share link ready: ${url}` });
    } catch (caught) {
      setStatus({
        tone: "error",
        id: entry.id,
        message:
          caught instanceof Error ? caught.message : "Could not create a share link right now.",
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleRevoke(entry: HistoryEntry) {
    if (busyId) return;
    setBusyId(entry.id);
    setStatus(null);
    try {
      await revokeShare(entry.id);
      setEntries((previous) =>
        previous.map((item) => (item.id === entry.id ? { ...item, shareId: null } : item)),
      );
      setStatus({
        tone: "ok",
        id: entry.id,
        message: `Share link revoked for "${entry.title}". The old link now returns 404; the lesson stays in your library.`,
      });
    } catch (caught) {
      setStatus({
        tone: "error",
        id: entry.id,
        message:
          caught instanceof Error ? caught.message : "Could not revoke this share link right now.",
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(entry: HistoryEntry) {
    if (busyId) return;
    setBusyId(entry.id);
    setStatus(null);
    try {
      await deleteLesson(entry.id);
      setEntries((previous) => previous.filter((item) => item.id !== entry.id));
      setConfirmDeleteId(null);
      setStatus({
        tone: "ok",
        message: `Deleted "${entry.title}" from your library.`,
      });
    } catch (caught) {
      setStatus({
        tone: "error",
        id: entry.id,
        message: caught instanceof Error ? caught.message : "Could not delete this lesson right now.",
      });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="library-panel" aria-labelledby="library-title">
      <div className="library-head">
        <div>
          <p className="eyebrow">Your saved lessons</p>
          <h1 id="library-title" className="library-title">
            Library
          </h1>
          <p className="library-lede">
            Reopen an earlier lesson without calling the AI again, share a read-only link, or clean
            up what you no longer need.
          </p>
        </div>
        <div className="library-head-actions">
          <Link className="btn btn-primary" href="/">
            <Plus size={16} aria-hidden="true" />
            New lesson
          </Link>
        </div>
      </div>

      {status ? (
        <p
          className={`library-status ${status.tone === "error" ? "is-error" : ""}`}
          role={status.tone === "error" ? "alert" : "status"}
          data-testid="library-status"
        >
          {status.message}
        </p>
      ) : null}

      {loading ? (
        <div className="library-empty" role="status" data-testid="library-loading">
          <History size={22} aria-hidden="true" />
          <p>Loading your library…</p>
        </div>
      ) : null}

      {!loading && error ? (
        <div className="library-empty" role="alert" data-testid="library-error">
          <History size={22} aria-hidden="true" />
          <p>{error}</p>
          <button type="button" className="btn btn-outline" onClick={retryLoad}>
            Try again
          </button>
        </div>
      ) : null}

      {!loading && !error && entries.length === 0 ? (
        <div className="library-empty" data-testid="library-empty">
          <History size={22} aria-hidden="true" />
          <h2 className="library-empty-title">No saved lessons yet</h2>
          <p>Generate a lesson and it will show up here, ready to reopen or share.</p>
          <Link className="btn btn-primary" href="/">
            Start with a topic
          </Link>
        </div>
      ) : null}

      {!loading && !error && entries.length > 0 ? (
        <ul className="library-grid" data-testid="library-grid">
          {entries.map((entry, index) => {
            const busy = busyId === entry.id;
            const confirming = confirmDeleteId === entry.id;
            return (
              <li key={entry.id}>
                <article className="library-card" data-testid="library-card">
                  <div className="library-cover" aria-hidden="true">
                    <span className="library-cover-index">{String(index + 1).padStart(2, "0")}</span>
                    <span className="template-chip">{entry.template}</span>
                    <span className="library-cover-mark">Theater Mode</span>
                  </div>
                  <div className="library-card-body">
                    <h2 className="library-card-title">{entry.title}</h2>
                    <p className="library-card-topic">{entry.topic}</p>
                    <p className="library-card-meta">
                      {entry.chapterCount > 0 ? (
                        <span>{entry.chapterCount} chapters</span>
                      ) : null}
                      <span>{entry.stepCount} steps</span>
                      <span className="library-time">
                        <Clock size={12} aria-hidden="true" />
                        {formatRelativeTime(entry.updatedAt) || "Saved"}
                      </span>
                    </p>
                    <div className="library-card-actions">
                      <Link
                        className="btn btn-primary btn-sm"
                        href={`/lessons/${entry.id}`}
                        aria-label={`Open lesson: ${entry.title}`}
                      >
                        Open lesson
                        <ArrowRight size={15} aria-hidden="true" />
                      </Link>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        disabled={busy}
                        onClick={() => void handleShare(entry)}
                        aria-label={
                          entry.shareId
                            ? `Copy link for ${entry.title}`
                            : `Create share link for ${entry.title}`
                        }
                      >
                        <Share2 size={14} aria-hidden="true" />
                        {entry.shareId ? "Copy link" : "Share"}
                      </button>
                      {entry.shareId ? (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={busy}
                          onClick={() => void handleRevoke(entry)}
                          aria-label={`Revoke link for ${entry.title}`}
                        >
                          <Unlink size={14} aria-hidden="true" />
                          Revoke link
                        </button>
                      ) : null}
                      {confirming ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            disabled={busy}
                            onClick={() => void handleDelete(entry)}
                            aria-label={`Confirm delete ${entry.title}`}
                          >
                            <Trash2 size={14} aria-hidden="true" />
                            Confirm delete
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={busy}
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={busy}
                          onClick={() => {
                            setConfirmDeleteId(entry.id);
                            setStatus(null);
                          }}
                          aria-label={`Delete lesson ${entry.title}`}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                          Delete
                        </button>
                      )}
                    </div>
                    {entry.shareId ? (
                      <p className="library-share-state">
                        Public link active: <code>/s/{entry.shareId}</code>
                      </p>
                    ) : null}
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
