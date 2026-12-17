"use client";

import Link from "next/link";
import { Library, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { StageMark } from "@/components/StageMark";
import { fetchHistory } from "@/lib/client/api";

export type SiteHeaderProps = {
  active?: "home" | "library";
};

/** Daylight editorial site header shared by landing, lesson, library and share pages. */
export function SiteHeader({ active }: SiteHeaderProps) {
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    void fetchHistory()
      .then((entries) => {
        if (alive) setCount(entries.length);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  return (
    <header className="site-header">
      <div className="site-shell header-row">
        <Link href="/" className="brand" title="Theater Mode home">
          <span className="brand-mark">
            <StageMark />
          </span>
          <span className="brand-word">
            <span className="brand-name">Theater Mode</span>
            <span className="brand-sub">Visual learning</span>
          </span>
        </Link>

        <div className="header-spacer" />

        <nav className="header-nav" aria-label="Primary">
          <Link
            href="/library"
            className={`header-link ${active === "library" ? "is-active" : ""}`}
            aria-current={active === "library" ? "page" : undefined}
          >
            <Library size={16} aria-hidden="true" />
            <span>Library</span>
            {count !== null && count > 0 ? (
              <span className="history-count" aria-label={`${count} saved lessons`}>
                {count}
              </span>
            ) : null}
          </Link>
          {active !== "home" ? (
            <Link className="btn btn-primary btn-sm" href="/">
              <Plus size={15} aria-hidden="true" />
              New lesson
            </Link>
          ) : null}
        </nav>
      </div>
    </header>
  );
}
