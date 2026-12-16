/**
 * Route detail: the headline OTP + distribution for one route, then when it is
 * worst (time-of-day, day-of-week) and the least reliable stops. Answers the
 * rider's follow-up: "is this route dependable, and when/where is it worst?"
 */
import { useEffect, useState } from "react";
import {
  api,
  type RouteReliability,
  type RouteTodReliability,
  type RouteDowReliability,
  type StopReliability,
} from "../api";
import { formatDelay, todLabel, todRank, dowLabel } from "../format";
import { DistributionBar } from "./DistributionBar";
import { CoverageBadge } from "./CoverageBadge";
import { Bars, type BarItem } from "./Bars";

interface Loaded {
  tod: RouteTodReliability[];
  dow: RouteDowReliability[];
  stops: StopReliability[];
}

export function RouteDetail({ agency, route }: { agency: string; route: RouteReliability }) {
  const [state, setState] = useState<"loading" | "error" | "ready">("loading");
  const [error, setError] = useState<string>("");
  const [data, setData] = useState<Loaded | null>(null);

  useEffect(() => {
    let cancelled = false;
    setState("loading");
    Promise.all([
      api.timeOfDay(agency, route.routeId),
      api.dayOfWeek(agency, route.routeId),
      api.stops(agency, route.routeId),
    ])
      .then(([tod, dow, stops]) => {
        if (cancelled) return;
        setData({ tod: tod.data, dow: dow.data, stops: stops.data });
        setState("ready");
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : "Failed to load route detail");
        setState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [agency, route.routeId]);

  const todItems: BarItem[] = (data?.tod ?? [])
    .slice()
    .sort((a, b) => todRank(a.todBand) - todRank(b.todBand))
    .map((t) => ({
      key: t.todBand,
      label: todLabel(t.todBand),
      otpPct: t.otpPct,
      sampleSize: t.sampleSize,
      lowCoverage: t.lowCoverage,
    }));

  const dowItems: BarItem[] = (data?.dow ?? [])
    .slice()
    .sort((a, b) => a.dow - b.dow)
    .map((d) => ({
      key: String(d.dow),
      label: dowLabel(d.dow),
      otpPct: d.otpPct,
      sampleSize: d.sampleSize,
      lowCoverage: d.lowCoverage,
    }));

  const stopItems: BarItem[] = (data?.stops ?? [])
    .slice()
    .sort((a, b) => a.otpPct - b.otpPct)
    .slice(0, 10)
    .map((s) => ({
      key: s.stopId,
      label: `Stop ${s.stopId}`,
      otpPct: s.otpPct,
      sampleSize: s.sampleSize,
      lowCoverage: s.lowCoverage,
    }));

  return (
    <section className="detail">
      <header className="detail-head">
        <h2>Route {route.routeId}</h2>
        <div className="headline">
          <span className="big-otp">{route.otpPct}%</span>
          <span className="big-otp-label">on time</span>
          <CoverageBadge sampleSize={route.sampleSize} lowCoverage={route.lowCoverage} />
        </div>
        <DistributionBar
          earlyN={route.earlyN}
          onTimeN={route.onTimeN}
          lateN={route.lateN}
          showLegend
        />
        <p className="muted">
          Median {formatDelay(route.p50DelaySecs)} · 90th percentile{" "}
          {formatDelay(route.p90DelaySecs)} (the bad tail)
        </p>
        {route.lowCoverage && (
          <p className="warn">
            Based on fewer than 20 observed arrivals — treat these figures as indicative.
          </p>
        )}
      </header>

      {state === "loading" && <p className="muted">Loading breakdowns…</p>}
      {state === "error" && <p className="warn">Couldn’t load breakdowns: {error}</p>}
      {state === "ready" && (
        <div className="breakdowns">
          <div>
            <h3>By time of day</h3>
            <Bars items={todItems} emptyText="No time-of-day data." />
          </div>
          <div>
            <h3>By day of week</h3>
            <Bars items={dowItems} emptyText="No day-of-week data." />
          </div>
          <div>
            <h3>Least reliable stops</h3>
            <Bars items={stopItems} emptyText="No stop-level data." />
          </div>
        </div>
      )}
    </section>
  );
}
