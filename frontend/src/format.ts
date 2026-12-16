import type { TodBand } from "./api";

/** Signed delay in seconds -> "+2m 4s" / "-3m" / "on time". */
export function formatDelay(secs: number): string {
  if (secs === 0) return "on time";
  const sign = secs > 0 ? "+" : "−";
  const a = Math.abs(secs);
  const m = Math.floor(a / 60);
  const s = a % 60;
  if (m === 0) return `${sign}${s}s`;
  if (s === 0) return `${sign}${m}m`;
  return `${sign}${m}m ${s}s`;
}

const TOD_LABELS: Record<TodBand, string> = {
  night: "Night (00–05)",
  am_peak: "AM peak (06–08)",
  midday: "Midday (09–14)",
  pm_peak: "PM peak (15–18)",
  evening: "Evening (19–23)",
};
const TOD_ORDER: TodBand[] = ["night", "am_peak", "midday", "pm_peak", "evening"];

export function todLabel(band: TodBand): string {
  return TOD_LABELS[band];
}
export function todRank(band: TodBand): number {
  return TOD_ORDER.indexOf(band);
}

const DOW = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export function dowLabel(dow: number): string {
  return DOW[dow] ?? String(dow);
}

/** Relative "how long ago" label for the data-freshness indicator. */
export function timeAgo(from: Date, now: Date = new Date()): string {
  const s = Math.max(0, Math.round((now.getTime() - from.getTime()) / 1000));
  if (s < 10) return "just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.floor(h / 24)} d ago`;
}
