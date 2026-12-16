"use client";

import { History } from "lucide-react";
import type { ReactNode } from "react";
import { StageMark } from "@/components/StageMark";

type SiteHeaderProps = {
  onHome: () => void;
  onHistory: () => void;
  historyActive?: boolean;
  historyCount?: number;
  children?: ReactNode;
};

export function SiteHeader({
  onHome,
  onHistory,
  historyActive = false,
  historyCount = 0,
  children,
}: SiteHeaderProps) {
  return (
    <header className="site-header">
      <div className="site-shell header-row">
        <button
          type="button"
          className="brand"
          onClick={onHome}
          aria-label="Theater Mode — back to start"
        >
          <span className="brand-mark">
            <StageMark />
          </span>
          <span>
            <span className="brand-name">Theater Mode</span>
            <span className="brand-sub">Visual learning</span>
          </span>
        </button>

        <div className="header-center">{children}</div>

        <button
          type="button"
          className={`btn btn-ghost header-history ${historyActive ? "is-active" : ""}`}
          onClick={onHistory}
          aria-pressed={historyActive}
        >
          <History size={16} aria-hidden="true" />
          <span>History</span>
          {historyCount > 0 ? (
            <span className="history-count" aria-label={`${historyCount} saved lessons`}>
              {historyCount}
            </span>
          ) : null}
        </button>
      </div>
    </header>
  );
}
