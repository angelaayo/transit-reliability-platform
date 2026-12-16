/**
 * Always-on collector.
 *
 * Polls the agency's VehiclePositions feed, dedupes by the feed's own timestamp
 * (only a snapshot whose timestamp advanced is stored), and persists each
 * distinct snapshot's vehicle rows. It is built to run unattended:
 *   - feed failures are logged and retried with exponential backoff, never fatal;
 *   - a stale feed (timestamp not advancing) is surfaced as a warning;
 *   - SIGINT/SIGTERM trigger a clean shutdown.
 *
 * Run: npm run collect
 */
import { pool } from "../db/pool.js";
import { config } from "../config.js";
import { getAdapter } from "../agencies.js";
import { log } from "../log.js";
import { fetchFeed } from "./feed.js";
import { extractObservations, insertObservations, getLastFeedTimestamp } from "./observations.js";

const POLL_MS = 15_000; // matches CapMetro's measured ~15s refresh
const FETCH_TIMEOUT_MS = 15_000;
const STALE_AFTER_MS = 90_000; // warn if the feed timestamp stops advancing this long
const GAP_WARN_SECONDS = 120; // a jump larger than this between stored snapshots = a coverage gap
const INITIAL_BACKOFF_MS = 5_000;
const MAX_BACKOFF_MS = 300_000;

// Optional: stop cleanly after N stored snapshots (for dev/testing). Unset = run forever.
const MAX_SNAPSHOTS = process.env.COLLECT_MAX_SNAPSHOTS
  ? Number(process.env.COLLECT_MAX_SNAPSHOTS)
  : null;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  const adapter = getAdapter(config.agency);
  log.info("collector starting", {
    agency: adapter.key,
    pollMs: POLL_MS,
    url: adapter.vehiclePositionsUrl,
  });

  let running = true;
  const stop = (signal: string): void => {
    if (running) {
      running = false;
      log.info("shutdown signal received; finishing current cycle", { signal });
    }
  };
  process.on("SIGINT", () => stop("SIGINT"));
  process.on("SIGTERM", () => stop("SIGTERM"));

  // Restart recovery: resume from the newest snapshot already stored, so a
  // restart doesn't lose our place and we can detect a gap in coverage.
  let lastFeedTs: number | null = await getLastFeedTimestamp(pool, adapter.key);
  if (lastFeedTs !== null) {
    log.info("resuming from stored snapshot", {
      lastFeedTimestamp: lastFeedTs,
      ageSeconds: Math.round(Date.now() / 1000 - lastFeedTs),
    });
  }
  let lastChangeAt = Date.now();
  let staleWarned = false;
  let failures = 0;
  let snapshotsStored = 0;
  let rowsStored = 0;

  while (running) {
    const tickStart = Date.now();
    try {
      const { feed, capturedAt } = await fetchFeed(adapter.vehiclePositionsUrl, FETCH_TIMEOUT_MS);
      failures = 0;
      const { feedTimestamp, rows } = extractObservations(feed, adapter.key, capturedAt);

      if (feedTimestamp === null) {
        log.warn("feed had no timestamp; skipping snapshot");
      } else if (feedTimestamp === lastFeedTs) {
        // Expected sometimes: we polled between refreshes. Only worth noting if
        // the feed has genuinely stopped advancing.
        if (!staleWarned && Date.now() - lastChangeAt > STALE_AFTER_MS) {
          log.warn("feed appears stale (timestamp not advancing)", {
            feedTimestamp,
            secondsSinceChange: Math.round((Date.now() - lastChangeAt) / 1000),
          });
          staleWarned = true;
        }
      } else {
        // Coverage gap: the feed jumped well past our last snapshot (an outage,
        // our downtime, or the agency's). Surface it so gaps are visible, not silent.
        if (lastFeedTs !== null && feedTimestamp - lastFeedTs > GAP_WARN_SECONDS) {
          log.warn("coverage gap detected", {
            previousFeedTimestamp: lastFeedTs,
            feedTimestamp,
            gapSeconds: feedTimestamp - lastFeedTs,
          });
        }
        const inserted = await insertObservations(pool, rows);
        snapshotsStored++;
        rowsStored += inserted;
        lastFeedTs = feedTimestamp;
        lastChangeAt = Date.now();
        staleWarned = false;
        log.info("snapshot stored", { feedTimestamp, vehicles: rows.length, inserted });
        if (MAX_SNAPSHOTS !== null && snapshotsStored >= MAX_SNAPSHOTS) {
          running = false;
          log.info("reached max snapshots; stopping", { maxSnapshots: MAX_SNAPSHOTS });
        }
      }
    } catch (err) {
      failures++;
      const backoff = Math.min(INITIAL_BACKOFF_MS * 2 ** (failures - 1), MAX_BACKOFF_MS);
      log.error("poll failed; backing off", {
        error: err instanceof Error ? err.message : String(err),
        consecutiveFailures: failures,
        backoffMs: backoff,
      });
      await sleep(backoff);
      continue;
    }

    if (running) await sleep(Math.max(0, POLL_MS - (Date.now() - tickStart)));
  }

  log.info("collector stopped", { snapshotsStored, rowsStored });
  await pool.end();
}

main().catch((err: unknown) => {
  log.error("collector crashed", { error: err instanceof Error ? err.message : String(err) });
  void pool.end();
  process.exitCode = 1;
});
