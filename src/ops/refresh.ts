/**
 * Refresh the route-reliability materialized view so the route summary reflects
 * the latest observations. Run: `npm run refresh:metrics` (after a collect).
 *
 * The other reliability views are plain views and are always current; only the
 * route summary is materialized, for fast list queries.
 */
import { pool } from "../db/pool.js";
import { log } from "../log.js";
import { refreshRouteReliability } from "../metrics/reliability.js";

refreshRouteReliability(pool)
  .then(async () => {
    log.info("route reliability refreshed");
    await pool.end();
  })
  .catch((err: unknown) => {
    log.error("route reliability refresh failed", {
      error: err instanceof Error ? err.message : String(err),
    });
    void pool.end();
    process.exitCode = 1;
  });
