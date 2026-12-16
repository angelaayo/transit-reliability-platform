/**
 * API endpoint tests. Drives the server with Fastify's .inject() (no real
 * socket). Seeds its OWN committed fixture (agency "apitest") so the tests pass
 * on any migrated database -- local or a fresh CI one -- rather than depending
 * on whatever real data happens to be loaded. The fixture is removed afterwards.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";
import { buildServer } from "./server.js";
import { refreshRouteReliability } from "../metrics/reliability.js";

const databaseUrl = process.env.DATABASE_URL ?? "postgres://transit:transit@localhost:5432/transit";
const pool = new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 2000 });

const AGENCY = "apitest";
const ROUTE = "RAPI";
const MIDNIGHT_CST = Date.UTC(2026, 11, 14, 6, 0, 0) / 1000; // local midnight, CST
const SCHED = 54000; // 15:00 local -> pm_peak

async function cleanup(): Promise<void> {
  await pool.query(`delete from vehicle_observation where agency = $1`, [AGENCY]);
  await pool.query(`delete from feed_version where agency = $1`, [AGENCY]); // cascades the rest
  await refreshRouteReliability(pool);
}

async function seed(): Promise<void> {
  await cleanup();
  const { rows } = await pool.query<{ id: string }>(
    `insert into feed_version (agency, source_file, feed_version, feed_start, feed_end, content_hash)
     values ($1, 't', 't', '2026-01-01', '2027-01-01', 'apitest-hash') returning id`,
    [AGENCY],
  );
  const fvId = rows[0]!.id;
  await pool.query(
    `insert into agency (feed_version_id, agency_id, agency_name, agency_timezone)
     values ($1, 'A', 'API Test', 'America/Chicago')`,
    [fvId],
  );
  await pool.query(
    `insert into routes (feed_version_id, route_id, route_type) values ($1, $2, 3)`,
    [fvId, ROUTE],
  );
  await pool.query(`insert into stops (feed_version_id, stop_id) values ($1, 'SAPI')`, [fvId]);

  // 5 mid-trip arrivals (non-origin) -> low-coverage route
  const delays = [0, 120, 600, -200, 300];
  for (const [i, delay] of delays.entries()) {
    const trip = `TAPI_${i}`;
    await pool.query(
      `insert into trips (feed_version_id, trip_id, route_id, service_id) values ($1, $2, $3, 'SVC')`,
      [fvId, trip, ROUTE],
    );
    await pool.query(
      `insert into stop_times (feed_version_id, trip_id, stop_sequence, stop_id, arrival_secs, departure_secs)
       values ($1, $2, 5, 'SAPI', $3, $3)`,
      [fvId, trip, SCHED],
    );
    await pool.query(
      `insert into vehicle_observation
         (agency, feed_timestamp, captured_at, entity_id, trip_id, route_id, start_date, current_stop_sequence, current_status)
       values ($1, $2, now(), $3, $4, $5, '20261214', 5, 1)`,
      [AGENCY, MIDNIGHT_CST + SCHED + delay, `a${i}`, trip, ROUTE],
    );
  }
  await refreshRouteReliability(pool);
}

let dbUp = false;
try {
  await pool.query("select 1");
  await seed();
  dbUp = true;
} catch {
  dbUp = false;
}

const app = buildServer({ pool, logger: false });
await app.ready();

after(async () => {
  if (dbUp) await cleanup();
  await app.close();
  await pool.end();
});

const skip = dbUp ? false : "database not reachable";

test("GET /health returns ok", { skip }, async () => {
  const res = await app.inject({ method: "GET", url: "/health" });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { status: "ok" });
});

test("GET /agencies includes the seeded agency", { skip }, async () => {
  const res = await app.inject({ method: "GET", url: "/agencies" });
  assert.equal(res.statusCode, 200);
  const body = res.json() as { data: { agency: string }[]; meta: { count: number } };
  assert.equal(body.meta.count, body.data.length);
  assert.ok(body.data.some((a) => a.agency === AGENCY));
});

test("GET routes for a known agency returns data", { skip }, async () => {
  const res = await app.inject({ method: "GET", url: `/agencies/${AGENCY}/routes` });
  assert.equal(res.statusCode, 200);
  const body = res.json() as { data: { routeId: string }[] };
  assert.ok(body.data.some((r) => r.routeId === ROUTE));
});

test("unknown agency yields a clean 404", { skip }, async () => {
  const res = await app.inject({ method: "GET", url: "/agencies/nope/routes" });
  assert.equal(res.statusCode, 404);
  const body = res.json() as { error: { message: string; statusCode: number } };
  assert.equal(body.error.statusCode, 404);
  assert.match(body.error.message, /[Uu]nknown agency/);
});

test("route reliability: default hides low-coverage; flag includes it", { skip }, async () => {
  const def = await app.inject({
    method: "GET",
    url: `/agencies/${AGENCY}/reliability/routes`,
  });
  assert.equal(def.statusCode, 200);
  // the seeded route is low-coverage, so the default view omits it
  assert.equal((def.json() as { meta: { count: number } }).meta.count, 0);

  const all = await app.inject({
    method: "GET",
    url: `/agencies/${AGENCY}/reliability/routes?includeLowCoverage=true`,
  });
  assert.equal(all.statusCode, 200);
  const body = all.json() as {
    data: { routeId: string; otpPct: number; lowCoverage: boolean }[];
    meta: { count: number; lowCoverageCount: number };
  };
  assert.ok(body.data.some((r) => r.routeId === ROUTE));
  assert.equal(body.meta.lowCoverageCount, body.data.filter((d) => d.lowCoverage).length);
  for (const r of body.data) assert.ok(r.otpPct >= 0 && r.otpPct <= 100);
});

test("bad pagination input yields a clean 400", { skip }, async () => {
  const res = await app.inject({
    method: "GET",
    url: `/agencies/${AGENCY}/reliability/stops?limit=0`,
  });
  assert.equal(res.statusCode, 400);
  assert.equal((res.json() as { error: { statusCode: number } }).error.statusCode, 400);
});

test("empty-result case returns 200 with an empty list", { skip }, async () => {
  const res = await app.inject({
    method: "GET",
    url: `/agencies/${AGENCY}/routes/__no_such_route__/reliability/time-of-day`,
  });
  assert.equal(res.statusCode, 200);
  const body = res.json() as { data: unknown[]; meta: { count: number } };
  assert.equal(body.data.length, 0);
  assert.equal(body.meta.count, 0);
});

test("unknown path yields a clean 404", { skip }, async () => {
  const res = await app.inject({ method: "GET", url: "/nope" });
  assert.equal(res.statusCode, 404);
});
