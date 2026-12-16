/**
 * Shows the sample size behind a number, and flags when it is too thin to trust.
 * Coverage is always visible so the UI never overclaims (METHODOLOGY.md).
 */
export function CoverageBadge({
  sampleSize,
  lowCoverage,
}: {
  sampleSize: number;
  lowCoverage: boolean;
}) {
  return (
    <span className="coverage">
      <span className="coverage-n">n={sampleSize}</span>
      {lowCoverage && (
        <span className="coverage-flag" title="Fewer than 20 observed arrivals — treat as indicative">
          low data
        </span>
      )}
    </span>
  );
}
