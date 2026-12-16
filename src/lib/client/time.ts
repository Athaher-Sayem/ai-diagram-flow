/** Human-friendly relative time for history entries ("5 min ago", "Yesterday"). */
export function formatRelativeTime(iso: string, now: number = Date.now()): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return "";
  const diff = Math.max(0, now - time);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;

  if (diff < minute) return "Just now";
  if (diff < hour) return `${Math.floor(diff / minute)} min ago`;
  if (diff < day) return `${Math.floor(diff / hour)} h ago`;
  if (diff < 7 * day) {
    const days = Math.floor(diff / day);
    return days === 1 ? "Yesterday" : `${days} days ago`;
  }
  return new Date(time).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
