/**
 * API endpoint tests. Drives the server with Fastify's .inject() (no real
 * socket) against the live database; skips if the database is unreachable.
 * The materialized route view is refreshed first so assertions are deterministic.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";
import { buildServer } from "./server.js";
import { refreshRouteReliability } from "../metrics/reliability.js";

const databaseUrl = process.env.DATABASE_URL ?? "postgres://transit:transit@localhost:5432/transit";
const pool = new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 2000 });

let dbUp = false;
try {
  await pool.query("select 1");
  await refreshRouteReliability(pool);
  dbUp = true;
} catch {
  dbUp = false;
}

const app = buildServer({ pool, logger: false });
await app.ready();

after(async () => {
  await app.close();
  await pool.end();
});

const skip = dbUp ? false : "database not reachable";

test("GET /health returns ok", { skip }, async () => {
  const res = await app.inject({ method: "GET", url: "/health" });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { status: "ok" });
});

test("GET /agencies lists capmetro", { skip }, async () => {
  const res = await app.inject({ method: "GET", url: "/agencies" });
  assert.equal(res.statusCode, 200);
  const body = res.json() as { data: { agency: string }[]; meta: { count: number } };
  assert.ok(Array.isArray(body.data));
  assert.equal(body.meta.count, body.data.length);
  assert.ok(
    body.data.some((a) => a.agency === "capmetro"),
    "capmetro present",
  );
});

test("GET routes for a known agency returns data", { skip }, async () => {
  const res = await app.inject({ method: "GET", url: "/agencies/capmetro/routes" });
  assert.equal(res.statusCode, 200);
  const body = res.json() as { data: unknown[] };
  assert.ok(body.data.length > 0, "capmetro has routes");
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
    url: "/agencies/capmetro/reliability/routes",
  });
  assert.equal(def.statusCode, 200);

  const all = await app.inject({
    method: "GET",
    url: "/agencies/capmetro/reliability/routes?includeLowCoverage=true",
  });
  assert.equal(all.statusCode, 200);
  const body = all.json() as {
    data: { otpPct: number; lowCoverage: boolean }[];
    meta: { count: number; lowCoverageCount: number };
  };
  // our single-evening sample is all low-coverage, so including it returns more
  const defCount = (def.json() as { meta: { count: number } }).meta.count;
  assert.ok(body.meta.count >= defCount);
  assert.equal(
    body.meta.lowCoverageCount,
    body.data.filter((d) => d.lowCoverage).length,
    "meta reports low-coverage honestly",
  );
  for (const r of body.data) assert.ok(r.otpPct >= 0 && r.otpPct <= 100);
});

test("bad pagination input yields a clean 400", { skip }, async () => {
  const res = await app.inject({
    method: "GET",
    url: "/agencies/capmetro/reliability/stops?limit=0",
  });
  assert.equal(res.statusCode, 400);
  const body = res.json() as { error: { statusCode: number } };
  assert.equal(body.error.statusCode, 400);
});

test("empty-result case returns 200 with an empty list", { skip }, async () => {
  const res = await app.inject({
    method: "GET",
    url: "/agencies/capmetro/routes/__no_such_route__/reliability/time-of-day",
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
