/**
 * A horizontal stacked bar showing the early / on-time / late split — the
 * distribution, not just one OTP number. Widths are proportional to counts.
 */
export function DistributionBar({
  earlyN,
  onTimeN,
  lateN,
  showLegend = false,
}: {
  earlyN: number;
  onTimeN: number;
  lateN: number;
  showLegend?: boolean;
}) {
  const total = earlyN + onTimeN + lateN;
  const pct = (n: number) => (total === 0 ? 0 : (n / total) * 100);
  const label = `${onTimeN} on time, ${lateN} late, ${earlyN} early of ${total}`;

  return (
    <div className="dist">
      <div className="dist-bar" role="img" aria-label={label}>
        {earlyN > 0 && (
          <span className="seg seg-early" style={{ width: `${pct(earlyN)}%` }} />
        )}
        {onTimeN > 0 && (
          <span className="seg seg-ontime" style={{ width: `${pct(onTimeN)}%` }} />
        )}
        {lateN > 0 && <span className="seg seg-late" style={{ width: `${pct(lateN)}%` }} />}
      </div>
      {showLegend && (
        <div className="dist-legend">
          <span>
            <i className="swatch seg-early" /> early
          </span>
          <span>
            <i className="swatch seg-ontime" /> on time
          </span>
          <span>
            <i className="swatch seg-late" /> late
          </span>
        </div>
      )}
    </div>
  );
}
