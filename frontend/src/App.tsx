import { useCallback, useEffect, useRef, useState } from "react";
import { api, type RouteReliability } from "./api";
import { timeAgo } from "./format";
import { RouteList } from "./components/RouteList";
import { RouteDetail } from "./components/RouteDetail";

const AGENCY = "capmetro";
const POLL_MS = 120_000; // quiet background refresh; metrics are slow-moving aggregates

export function App() {
  const [routes, setRoutes] = useState<RouteReliability[]>([]);
  const [state, setState] = useState<"loading" | "error" | "ready">("loading");
  const [error, setError] = useState("");
  const [includeLowCoverage, setIncludeLowCoverage] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [now, setNow] = useState(() => new Date());
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const load = useCallback(
    async (silent: boolean) => {
      if (!silent) setState("loading");
      try {
        const res = await api.routeReliability(AGENCY, includeLowCoverage);
        if (!alive.current) return;
        setRoutes(res.data);
        setLastUpdated(new Date());
        setState("ready");
      } catch (e: unknown) {
        if (!alive.current) return;
        // a silent (background) refresh shouldn't blow away a good screen
        if (!silent) {
          setError(e instanceof Error ? e.message : "Failed to load routes");
          setState("error");
        }
      }
    },
    [includeLowCoverage],
  );

  // (re)load on mount and whenever the low-coverage toggle changes
  useEffect(() => {
    void load(false);
  }, [load]);

  // keep it fresh without a manual refresh: on tab focus + a quiet poll
  useEffect(() => {
    const refresh = (): void => void load(true);
    const onVisible = (): void => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisible);
    const poll = setInterval(refresh, POLL_MS);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(poll);
    };
  }, [load]);

  // tick so the "data as of" label stays current between refreshes
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);

  const selectedRoute = routes.find((r) => r.routeId === selected) ?? null;
  const lowCov = routes.filter((r) => r.lowCoverage).length;

  return (
    <div className="app">
      <header className="app-head">
        <h1>Transit Reliability</h1>
        <p className="sub">
          Capital Metro (Austin) — how often buses actually arrive on time, measured from live
          vehicle positions against the schedule.
        </p>
      </header>

      <div className="controls">
        <label>
          <input
            type="checkbox"
            checked={includeLowCoverage}
            onChange={(e) => setIncludeLowCoverage(e.target.checked)}
          />
          Include low-coverage routes
        </label>
        {state === "ready" && lowCov > 0 && (
          <span className="muted">
            {lowCov} of {routes.length} shown are low-coverage (treat as indicative).
          </span>
        )}
        <span className="controls-spacer" />
        {lastUpdated && (
          <span className="freshness">
            data as of {timeAgo(lastUpdated, now)}
            <button type="button" className="refresh-btn" onClick={() => void load(true)}>
              Refresh
            </button>
          </span>
        )}
      </div>

      {state === "loading" && <p className="muted">Loading reliability…</p>}
      {state === "error" && <p className="warn">Couldn’t load data: {error}</p>}

      {state === "ready" && (
        <main className="layout">
          <div className="col-list">
            <h2>Routes (worst on-time first)</h2>
            <RouteList routes={routes} selectedRouteId={selected} onSelect={setSelected} />
          </div>
          <div className="col-detail">
            {selectedRoute ? (
              <RouteDetail agency={AGENCY} route={selectedRoute} />
            ) : (
              <p className="muted">Select a route to see when and where it runs late.</p>
            )}
          </div>
        </main>
      )}

      <footer className="app-foot">
        <p className="muted">
          On-time = 1 min early to 5 min late. Origin stops excluded (layovers). Numbers sharpen as
          more days of observations accumulate. See METHODOLOGY.md.
        </p>
      </footer>
    </div>
  );
}
