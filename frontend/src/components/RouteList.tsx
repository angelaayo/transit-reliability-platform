/**
 * The overview: routes ranked worst-OTP-first, each with its distribution and
 * coverage. This is the rider's entry point — "which routes are dependable?"
 */
import type { RouteReliability } from "../api";
import { formatDelay } from "../format";
import { DistributionBar } from "./DistributionBar";
import { CoverageBadge } from "./CoverageBadge";

export function RouteList({
  routes,
  selectedRouteId,
  onSelect,
}: {
  routes: RouteReliability[];
  selectedRouteId: string | null;
  onSelect: (routeId: string) => void;
}) {
  if (routes.length === 0) {
    return <p className="muted">No routes with reliability data yet.</p>;
  }
  return (
    <ul className="route-list">
      {routes.map((r) => (
        <li key={r.routeId}>
          <button
            type="button"
            className={r.routeId === selectedRouteId ? "route-row selected" : "route-row"}
            aria-pressed={r.routeId === selectedRouteId}
            onClick={() => onSelect(r.routeId)}
          >
            <span className="route-name">Route {r.routeId}</span>
            <span className="route-otp">{r.otpPct}% on time</span>
            <DistributionBar earlyN={r.earlyN} onTimeN={r.onTimeN} lateN={r.lateN} />
            <span className="route-median" title="median delay">
              med {formatDelay(r.p50DelaySecs)}
            </span>
            <CoverageBadge sampleSize={r.sampleSize} lowCoverage={r.lowCoverage} />
          </button>
        </li>
      ))}
    </ul>
  );
}
