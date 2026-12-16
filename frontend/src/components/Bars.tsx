/**
 * A small set of labelled OTP bars (0–100%), used for the time-of-day,
 * day-of-week, and stop breakdowns. Low-coverage rows are dimmed and flagged so
 * a thin bar is never read as a confident one.
 */
import { CoverageBadge } from "./CoverageBadge";

export interface BarItem {
  key: string;
  label: string;
  otpPct: number;
  sampleSize: number;
  lowCoverage: boolean;
}

export function Bars({ items, emptyText }: { items: BarItem[]; emptyText: string }) {
  if (items.length === 0) return <p className="muted">{emptyText}</p>;
  return (
    <ul className="bars">
      {items.map((it) => (
        <li key={it.key} className={it.lowCoverage ? "bar-row dim" : "bar-row"}>
          <span className="bar-label">{it.label}</span>
          <span className="bar-track">
            <span
              className="bar-fill"
              style={{ width: `${Math.max(0, Math.min(100, it.otpPct))}%` }}
            />
          </span>
          <span className="bar-value">{it.otpPct}%</span>
          <CoverageBadge sampleSize={it.sampleSize} lowCoverage={it.lowCoverage} />
        </li>
      ))}
    </ul>
  );
}
