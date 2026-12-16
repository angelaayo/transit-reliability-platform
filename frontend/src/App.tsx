import { useEffect, useState } from "react";
import { api, type RouteReliability } from "./api";
import { RouteList } from "./components/RouteList";
import { RouteDetail } from "./components/RouteDetail";

const AGENCY = "capmetro";

export function App() {
  const [routes, setRoutes] = useState<RouteReliability[]>([]);
  const [state, setState] = useState<"loading" | "error" | "ready">("loading");
  const [error, setError] = useState("");
  const [includeLowCoverage, setIncludeLowCoverage] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setState("loading");
    api
      .routeReliability(AGENCY, includeLowCoverage)
      .then((res) => {
        if (cancelled) return;
        setRoutes(res.data);
        setState("ready");
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : "Failed to load routes");
        setState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [includeLowCoverage]);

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
