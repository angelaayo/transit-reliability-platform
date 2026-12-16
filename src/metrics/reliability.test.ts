/**
 * Tests the reliability metrics layer against a real Postgres. Most assertions
 * run against the PLAIN views (v_stop_arrival + the by-tod/dow/stop views) inside
 * a transaction that is ROLLed BACK, so seeded data is visible to on-demand views
 * but nothing persists. The MATERIALIZED route view is covered by a separate
 * smoke test, because a materialized view only reflects COMMITTED data and so
 * cannot see an uncommitted, rolled-back seed.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { Pool, type PoolClient } from "pg";
import {
  getReliabilityByTimeOfDay,
  getReliabilityByDayOfWeek,
  getRouteReliability,
  refreshRouteReliability,
} from "./reliability.js";

const databaseUrl = process.env.DATABASE_URL ?? "postgres://transit:transit@localhost:5432/transit";
const pool = new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 2000 });

let dbUp = false;
try {
  await pool.query("select 1");
  dbUp = true;
} catch {
  dbUp = false;
}
after(async () => {
  await pool.end();
});
const skip = dbUp ? false : "database not reachable";

// Local midnight (CST, UTC-6) for 2026-12-14, in epoch seconds. December is not
// a DST-transition day, so scheduled instant = this + scheduled seconds.
const MIDNIGHT_CST = Date.UTC(2026, 11, 14, 6, 0, 0) / 1000;
const SERVICE_DATE = "20261214";

async function seedCommon(client: PoolClient): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `insert into feed_version (agency, source_file, feed_version, feed_start, feed_end, content_hash)
     values ('metrics-test', 't', 't', '2026-01-01', '2027-01-01', 'metrics-hash') returning id`,
  );
  const fvId = rows[0]!.id;
  await client.query(
    `insert into agency (feed_version_id, agency_id, agency_name, agency_timezone)
     values ($1, 'T', 'Test', 'America/Chicago')`,
    [fvId],
  );
  await client.query(
    `insert into routes (feed_version_id, route_id, route_type) values ($1, 'R1', 3)`,
    [fvId],
  );
  await client.query(`insert into stops (feed_version_id, stop_id) values ($1, 'S1')`, [fvId]);
  return fvId;
}

let entity = 0;
async function seedArrival(
  client: PoolClient,
  fvId: string,
  trip: string,
  seq: number,
  scheduledSecs: number,
  delaySecs: number,
): Promise<void> {
  const feedTs = MIDNIGHT_CST + scheduledSecs + delaySecs;
  await client.query(
    `insert into trips (feed_version_id, trip_id, route_id, service_id) values ($1, $2, 'R1', 'SVC')`,
    [fvId, trip],
  );
  await client.query(
    `insert into stop_times (feed_version_id, trip_id, stop_sequence, stop_id, arrival_secs, departure_secs)
     values ($1, $2, $3, 'S1', $4, $4)`,
    [fvId, trip, seq, scheduledSecs],
  );
  await client.query(
    `insert into vehicle_observation
       (agency, feed_timestamp, captured_at, entity_id, trip_id, route_id, start_date, current_stop_sequence, current_status)
     values ('metrics-test', $1, now(), $2, $3, 'R1', $4, $5, 1)`,
    [feedTs, `m${entity++}`, trip, SERVICE_DATE, seq],
  );
}

test("arrival collapse, on-time classification, percentiles, exclusions", { skip }, async () => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const fv = await seedCommon(client);

    // all scheduled 15:00 (pm_peak) unless noted
    const SCHED_PM = 54000; // 15:00:00 local
    await seedArrival(client, fv, "T_DUP", 5, SCHED_PM, 120); // on_time (+2m)
    // a LATER sample at the same stop: the collapse must keep the earlier one
    await client.query(
      `insert into vehicle_observation
         (agency, feed_timestamp, captured_at, entity_id, trip_id, route_id, start_date, current_stop_sequence, current_status)
       values ('metrics-test', $1, now(), $2, 'T_DUP', 'R1', $3, 5, 1)`,
      [MIDNIGHT_CST + SCHED_PM + 400, `m${entity++}`, SERVICE_DATE],
    );
    await seedArrival(client, fv, "T_LATE", 6, SCHED_PM, 600); // late (+10m)
    await seedArrival(client, fv, "T_EARLY", 7, SCHED_PM, -200); // early (-3m20s)
    await seedArrival(client, fv, "T_ORIG", 1, SCHED_PM, 600); // origin -> excluded
    await seedArrival(client, fv, "T_MID", 5, 91800, 0); // 25:30 -> 'night', on_time

    // v_stop_arrival: T_DUP collapsed to one row at the EARLIER delay (+120)
    const arrivals = await client.query(
      `select trip_id, delay_seconds, on_time_status, is_origin, tod_band
       from v_stop_arrival where agency = 'metrics-test' order by trip_id`,
    );
    const byTrip = new Map(arrivals.rows.map((r) => [r.trip_id as string, r]));
    assert.equal(arrivals.rows.length, 5, "5 distinct arrivals (duplicate collapsed)");
    assert.equal(Number(byTrip.get("T_DUP")!.delay_seconds), 120, "kept earliest sample");
    assert.equal(byTrip.get("T_DUP")!.on_time_status, "on_time");
    assert.equal(byTrip.get("T_DUP")!.tod_band, "pm_peak");
    assert.equal(byTrip.get("T_LATE")!.on_time_status, "late");
    assert.equal(byTrip.get("T_EARLY")!.on_time_status, "early");
    assert.equal(byTrip.get("T_ORIG")!.is_origin, true);
    assert.equal(byTrip.get("T_MID")!.tod_band, "night", "25:30 wraps to night");

    // pm_peak metrics EXCLUDE the origin: {on_time:+120, late:+600, early:-200}
    const tod = await getReliabilityByTimeOfDay(client, {
      agency: "metrics-test",
      routeId: "R1",
    });
    const pm = tod.find((t) => t.todBand === "pm_peak")!;
    assert.ok(pm, "pm_peak band present");
    assert.equal(pm.sampleSize, 3, "origin excluded from the count");
    assert.equal(pm.onTimeN, 1);
    assert.equal(pm.otpPct, 33.3);
    assert.equal(pm.p50DelaySecs, 120, "median of [-200,120,600]");
    assert.equal(pm.p90DelaySecs, 504, "p90 of [-200,120,600]");
    assert.equal(pm.lowCoverage, true, "thin data flagged");

    // day-of-week: after-midnight trip attributed to the SERVICE day, not +1
    const { rows: dowRows } = await client.query<{ d: number }>(
      `select extract(isodow from date '2026-12-14')::int as d`,
    );
    const expectedDow = Number(dowRows[0]!.d);
    const dow = await getReliabilityByDayOfWeek(client, { agency: "metrics-test", routeId: "R1" });
    assert.ok(
      dow.every((r) => r.dow === expectedDow),
      "all arrivals on the 12-14 service day, incl. the 25:30 trip",
    );
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});

test("materialized route view refreshes and reads back sanely", { skip }, async () => {
  await refreshRouteReliability(pool);
  const routes = await getRouteReliability(pool, { includeLowCoverage: true });
  assert.ok(Array.isArray(routes));
  for (const r of routes) {
    assert.ok(r.otpPct >= 0 && r.otpPct <= 100, "otp is a percentage");
    assert.ok(r.sampleSize >= 0);
  }
});
