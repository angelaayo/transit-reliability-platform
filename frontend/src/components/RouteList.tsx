/**
 * The overview: routes ranked worst-OTP-first, each a card with clear hierarchy
 * (route + on-time %, then its distribution, then median + coverage). This is
 * the rider's entry point — "which routes are dependable?"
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
            className={r.routeId === selectedRouteId ? "route-card selected" : "route-card"}
            aria-pressed={r.routeId === selectedRouteId}
            onClick={() => onSelect(r.routeId)}
          >
            <div className="route-card-top">
              <span className="route-title">Route {r.routeId}</span>
              <span className="route-otp">
                <strong>{r.otpPct}%</strong> on time
              </span>
            </div>
            <DistributionBar earlyN={r.earlyN} onTimeN={r.onTimeN} lateN={r.lateN} />
            <div className="route-card-meta">
              <span>median {formatDelay(r.p50DelaySecs)}</span>
              <CoverageBadge sampleSize={r.sampleSize} lowCoverage={r.lowCoverage} />
            </div>
          </button>
        </li>
      ))}
    </ul>
  );
}
