# Transit Reliability Platform

_Last updated: 2026-12-16_

## What this project is
Analyze public-transit reliability: compare **scheduled** service (GTFS static) against
**observed** operations (GTFS-Realtime vehicle positions) to measure delays, on-time performance,
and reliability patterns. Design is **agency-agnostic**. We **start with Capital Metro (Austin, TX)**
because its data is fully open (no key) so we're never blocked. **DART (Dallas)** is an *optional*
future adapter (realtime gated; access request may never be answered) — a nice-to-have if access ever
comes, not a dependency. Goal is a well-engineered, interview-defensible project — see `CLAUDE.md`.

## Current phase
**Fully deployed and public. Nothing required next.**
Sequence: … → Iteration 6 ✅ → Iteration 7 ✅ → **cloud pipeline LIVE → public URL LIVE.**
Live dashboard: **https://transit-reliability.onrender.com** (reads Neon; free tier sleeps when idle).

## Completed milestones
- **MCP server (2026-12-16).** `npm run mcp` — an MCP server over stdio exposing the reliability data
  as 6 tools (`list_agencies`, `list_routes`, `route_reliability`, `route_by_time_of_day`,
  `route_by_day_of_week`, `worst_stops`) so an AI agent can answer "is my bus late?". Wraps the same
  readers as the REST API, so numbers + honesty caveats (sample size, LOW CONFIDENCE <20, origin
  excluded) match. Each tool returns a human summary + structured JSON. `src/mcp/{server,start}.ts`
  (SDK `@modelcontextprotocol/sdk` + `zod`; `tsx`/stdio, logs only to stderr). Hermetic in-memory test
  (`src/mcp/server.test.ts`). Docs: `MCP.md` (+ Claude Desktop / Claude Code registration). First of the
  resume-roadmap features (see memory `transit-resume-roadmap`); LLM alerts pipeline is next, pending a
  Claude API key + cost estimate. (Pre-existing moderate audit advisory in `glob` via
  `gtfs-realtime-bindings`' build-time CLI dep — not runtime, no safe fix; left as-is.)
- **Public URL LIVE (2026-12-16): https://transit-reliability.onrender.com** — one free **Render** web
  service (blueprint `render.yaml`) runs the API, which serves the built `frontend/dist` at `/` as a
  single origin (no proxy/CORS: `@fastify/static`; `start.ts` binds `0.0.0.0` + host `PORT`; `tsx` and
  `@fastify/static` moved to `dependencies`; `frontend/.env.production` sets an empty `VITE_API_BASE`).
  Angela entered the Neon `DATABASE_URL` in the Render dashboard (secret, `sync:false`). Free service
  sleeps after ~15 min idle and cold-starts in ~30-50s — expected. **Two pipeline gaps surfaced when the
  deployed site came up empty, both fixed:** (1) the cron collected realtime but **never imported the
  GTFS static schedule** into Neon → `ingest:static` now downloads the agency feed when given no path
  (adapter gained `gtfsStaticUrl`; capmetro = `r4v4-vz24` on data.texas.gov), plus a weekly
  `refresh-static.yml` workflow. (2) the route list reads a **materialized view nothing refreshed** →
  added `src/ops/refresh.ts` / `npm run refresh:metrics`, now run after each hourly collect in
  `collect.yml`. Verified live: 32 routes with real OTP/p50/p90 (all `lowCoverage` — samples still
  small, grows hourly).
- **Deploy — cloud data pipeline LIVE (2026-12-16).** Angela created a free **Neon** (Lakebase Postgres)
  project — plain Postgres only, no add-on services — and set its pooled connection string as the repo
  secret `DATABASE_URL` herself (never shared in chat). First manual `collect.yml` run applied all 4
  migrations to Neon and stored a live snapshot (372 vehicles / 372 rows). The **hourly cron is now
  active** and collects automatically; no 72h fuse (real account, not claimable). Remaining optional:
  host the API + frontend at a public URL (reads Neon) for a shareable dashboard. Note: local dev still
  points at the local Docker DB; to view Neon data locally, set DATABASE_URL to the Neon string in .env.
- **Iteration 7 hardening (2026-12-16): CI, collector resilience, retention, docs.** **CI**
  (`.github/workflows/ci.yml`): backend job runs migrate + typecheck/lint/format/test against a real
  Postgres 17 service; frontend job runs typecheck/test/build. Made the **API tests hermetic** (seed
  their own `apitest` fixture + clean up) so they pass on a fresh CI DB, not just a locally-populated
  one. **Collector hardening**: restart recovery (resumes from the newest stored snapshot via
  `getLastFeedTimestamp`) + **coverage-gap warning** when the feed jumps >120s past the last snapshot.
  **Retention**: `src/ops/retention.ts` `pruneObservations` + `npm run prune` (RETENTION_DAYS, default
  90) — resolves the open retention decision (keep raw for a window; persist a daily summary before
  pruning = documented follow-up). **Docs**: README rewritten (architecture diagram, full-pipeline
  run-book, data sources/licenses, limitations), `.env.example` extended (API/collect vars). Tests
  28 backend + 9 frontend, all PASS. **Remaining: deploy (awaits Angela's hosting decision).**
- **Iteration 6 done (2026-12-16): frontend dashboard.** Primary user decided: **a rider deciding if a
  route is dependable** (planner = secondary). Stack: **React 19 + Vite + TypeScript** in a self-contained
  `frontend/` package (own tooling; excluded from root eslint/prettier). Views: routes ranked worst-OTP-
  first (distribution bar + coverage), and a route detail (headline OTP, early/on-time/late distribution,
  breakdowns by time-of-day / day-of-week / least-reliable stops). **No charting lib** — hand-drawn CSS
  bars (avoids chart-junk); **no map** (doesn't earn its place for the rider question; PostGIS stays
  deferred). Coverage honesty throughout (`n=`, "low data" flags, p90 "bad tail", on-time-window footnote).
  API client in `src/api.ts` (types mirror backend `src/api/types.ts`; shared-types package = later
  refinement). Loading/empty/error states at app + detail. Dev proxies `/api`→:3000 (no CORS). Vitest +
  Testing Library: 9 tests (api client parse/error, DistributionBar, RouteList, App integration w/ mocked
  api) + production `vite build` OK. Verified end-to-end live: real data served through the Vite proxy
  from the running API. `frontend/README.md` has run steps.
- **Iteration 5 done (2026-12-16): backend API.** Framework decision: **Fastify** (first-class TS,
  built-in JSON-schema input validation, pino logging; minimal, not microservices) — adds no new audit
  advisories beyond the pre-existing build-only ones. `src/api/server.ts` `buildServer({pool})` returns
  a Fastify app (tested via `.inject()`, no socket); `start.ts` = `npm run api` (API_HOST/PORT, graceful
  shutdown). Endpoints serve the **pre-aggregated views** (not raw rows): `/health`, `/agencies`,
  `/agencies/:a/routes`, `/agencies/:a/reliability/routes` (`includeLowCoverage`), per-route
  `/reliability/time-of-day` & `/day-of-week`, paginated `/agencies/:a/reliability/stops`. Consistent
  envelopes (`{data,meta}` / `{error}`), `meta.lowCoverageCount` keeps coverage honesty on the wire,
  schema-validated input → clean 400, unknown agency → 404, no internal-error leakage. Shared types in
  `src/api/types.ts` (frontend will import). Docs in **`API.md`**. 8 inject tests (+ live boot smoke
  check) → 25 tests total, all PASS. Known simplification: stop pagination slices in-app (data small).
- **Iteration 4 done (2026-12-16): reliability metrics & methodology.** Decisions: arrival = **earliest
  STOPPED_AT** sample (collapse ~15s snapshots to one arrival per trip/stop); **on-time window −1/+5 min**
  (−60s..+300s); **exclude origin stop** (layover noise); report the **distribution** (p50/p90 + early/
  on-time/late split), not just a mean; **every aggregate carries sample_size + a `low_coverage` (<20)
  flag** — thin data is flagged, never hidden. Migration `004`: `v_stop_arrival` (DISTINCT ON earliest),
  **materialized** `mv_reliability_by_route` (headline, with refresh fn), plain views by time-of-day /
  day-of-week / stop. Time-of-day uses scheduled local hour; day-of-week uses **service date** so
  after-midnight (≥24:00) trips attribute to the right day. Typed readers `src/metrics/reliability.ts`
  (+ `refreshRouteReliability`). Methodology written to **`METHODOLOGY.md`** (tracked). DB-backed tests
  (txn+ROLLBACK for plain views; smoke test for the mv) assert collapse, classification, p50/p90,
  origin exclusion, after-midnight DOW. All checks PASS (17 tests). Real data sanity (one evening, all
  low-coverage): e.g. route 1 ≈ 40% OTP / p90 +584s; route 10 ≈ 88% OTP — numbers sharpen as the
  collector runs across more days.
- **Iteration 3 done (2026-12-14): matching layer (observation → schedule → delay).** Decision:
  a **SQL view** `v_stop_observation` (migration `003`), NOT a materialized table — stores nothing,
  always in sync, one source of truth; materialize later in Iter 4 only if slow. The view joins
  observation → feed_version-in-effect (by service date) → stop_times on `(feed_version, trip_id,
  current_stop_sequence)` and computes `delay_seconds = actual − scheduled` (positive = late).
  Timezone/DST handled in Postgres via `AT TIME ZONE 'America/Chicago'` + GTFS noon−12h reference;
  `make_interval` covers after-midnight (≥24:00:00). Typed reader `src/match/stop-observations.ts`
  (`getStopObservations` with agency/route/status/serviceDate/excludeFirstStop/limit filters).
  DB-backed test (`stop-observations.test.ts`, txn + ROLLBACK, skips if no DB) asserts CDT, CST, and
  after-midnight delays exactly. **Live finding:** mid-trip median delay ≈ **+2.0 min** (credible OTP
  signal); **first-stop (seq 1) delay is misleading** — buses lay over/stage there, median ≈ −6.8 min
  "early" — so metrics (Iter 4) should exclude/downweight the origin stop. All checks PASS (15 tests).
- Repo reset; later renamed to `angelaayo/transit-reliability-platform` (private) on 2026-12-15
  (was `DFW-Transport-Reliability`; GitHub redirects the old URL).
- `CLAUDE.md` distilled from the original brief (`docs/briefs/collaboration-brief.md`).
- Roadmap brief preserved at `docs/briefs/roadmap-brief.md` (real roadmap not written yet).
- **DART feasibility investigation** → `docs/feasibility/dart-feasibility.md`.
- **Data source decided: Capital Metro (Austin)** — open, no key (DART realtime is gated).
- **CapMetro data spike done (2026-12-12)** — static inspected + realtime decoded; realtime
  `trip_id` joins **1:1 exactly** to static `trip_id` (clean DB join, no spatial matching needed).
- **Stack decided (2026-12-12): TypeScript/Node + PostgreSQL + local-first.** One language across
  collector/API/dashboard; Postgres does joins + time-series + SQL aggregation; run locally while
  building and revisit always-on hosting later. PostGIS deferred (not needed — matching is a join).
- **Iteration 0 done (2026-12-12): reproducible environment.** Node/TS project (ESM, strict tsconfig),
  ESLint + Prettier, Node built-in test runner via tsx, pinned Postgres 17 in docker-compose,
  env-driven `src/config.ts` (fails loudly), shared `src/db/pool.ts`, connectivity test. `npm run`
  typecheck/lint/format:check/test all PASS. Git re-initialized locally; committed `31785ce`.
- **GitHub push set up (2026-12-12).** Remote `origin` = `angelaayo/transit-reliability-platform` (private),
  branch `main` (tracking set). History rewritten to exclude `docs/`; **`docs/` is git-ignored and
  must NEVER be pushed** (internal planning/feasibility, incl. DART email draft — kept local only).
  CLAUDE.md, PROGRESS.md, README.md, development-roadmap.md ARE tracked/pushed.
- **Iteration 2 done (2026-12-13): realtime collector.** Decisions: poll ~15s + dedupe by feed
  timestamp; **store full snapshots now, reduce later**. Measured CapMetro VP feed cadence first
  (`src/realtime/measure-cadence.ts`): refreshes ~every 15s (12/18 jitter), ~250 vehicles/snapshot,
  data 1–26s old on arrival. Built: `src/realtime/feed.ts` (fetch+decode protobuf via
  gtfs-realtime-bindings, with timeout), `observations.ts` (extract typed rows + batched insert with
  ON CONFLICT DO NOTHING), `collect.ts` (always-on loop: dedupe, exponential backoff on failure,
  stale-feed warning, clean SIGINT/SIGTERM shutdown + bounded `COLLECT_MAX_SNAPSHOTS` mode),
  `log.ts` (JSON logger), `agencies.ts` (adapter registry). Migration `002_vehicle_observations.sql`
  (raw, NOT linked to schedule — matching is Iter 3). Fixture-based tests (no network).
  Verified live: stored snapshots, 252 distinct vehicles, dedup works. Dep: gtfs-realtime-bindings
  (3 moderate audit advisories are in build-only protobufjs-cli, not the runtime decode path).
- **Iteration 1 done (2026-12-12): static GTFS ingestion & schema.** Decisions: composite natural keys
  `(feed_version_id, gtfs_id)`; minimal SQL migration runner (`src/db/migrate.ts`, numbered
  `migrations/*.sql`, idempotent). Schema `001_schedule_schema.sql` = feed_version/agency/routes/
  stops/trips/stop_times/calendar_dates (shapes/fares/transfers deferred). Parsers (`src/gtfs/parse.ts`,
  10 unit tests): GTFS time→seconds (handles ≥24:00), YYYYMMDD→ISO, empty→null, loud throws. Loader
  (`src/ingest/static.ts`) via fflate (skips shapes) + csv-parse (BOM-aware), batched multi-row
  inserts in one tx, idempotent by zip sha256. Ran on real feed: 70 routes / 2,351 stops / 26,147
  trips / **879,408 stop_times** / 240 calendar_dates; 21,043 after-midnight times; 0 orphans; tz
  America/Chicago from feed. Deps added: csv-parse, fflate.

## Chosen data source — Capital Metro (Austin), open, no key [CONFIRMED via Transitland registry]
- Static: `https://data.texas.gov/download/r4v4-vz24/application/zip`
- Vehicle positions: `https://data.texas.gov/download/eiei-9rpf/application%2Foctet-stream`
- Trip updates: `https://data.texas.gov/download/rmk2-acnw/application%2Foctet-stream`
- Plus a service-alerts feed. License: derived products OK, no attribution required.
- Open fallback: **VIA San Antonio** (`http://gtfs.viainfo.net/vehicle/vehiclepositions.pb`, etc.).

## Key findings (full detail + confirmed/assumption tags in the feasibility doc)
- **DART static** is open (`.../google_transit.zip`, 92 routes, includes `shapes`) but **DART
  realtime is gated** — no self-service portal sign-up; access emailed, pending. Transitland
  relays only DART static. No DFW agency offers keyless realtime (DCTA = Swiftly key).
- Design rule: **vehicle positions = observations; trip updates = predictions.** Reliability is
  built from observations only.
- GTFS time trap: `arrival_time` can exceed 24:00:00 (after-midnight trips) — must handle.

## Open questions / blockers
1. ~~trip_id / matching?~~ **Resolved (spike): realtime `trip_id` == static `trip_id` exactly (1:1);
   `route_id`/`stop_id` join directly; `current_stop_sequence`+`current_status` present → matching
   is a clean DB join.** (~180/262 vehicles on scheduled trips in the sample snapshot.)
2. ~~CapMetro realtime refresh cadence?~~ **Resolved (measured 2026-12-13): ~15s refresh
   (12/18s jitter), ~250 vehicles/snapshot, 0 failures over the probe.** Socrata rate limits not hit
   at 15s polling; watch for throttling if we ever poll faster.
3. Active-vehicle counts (storage sizing).
4. DART access — awaiting reply to the request email (`docs/feasibility/dart-access-request-email.md`).

## Immediate next step
Core project COMPLETE and **deployed publicly** (https://transit-reliability.onrender.com, reads Neon).
Cloud collection LIVE (hourly cron collects + refreshes the route view; weekly workflow refreshes the
static schedule). **Nothing required next** — data accumulates on its own; revisit in ~a week
(≈2026-12-23) as the dashboard fills out. **Optional when wanted:** dashboard search/sort/filters.
Monitor the hourly cron occasionally (Actions tab) to confirm it keeps collecting.

## Future enhancements (deferred)
- **Dashboard search / sort / filters** — revisit ~2026-12-23, once the cron has accumulated enough
  data that the route list is worth filtering (e.g. "show only low-reliability routes"). Angela saw
  the dashboard 2026-12-16 and was happy to leave it as-is until then.
- **Auto-refresh + "data as of <time>" freshness indicator** — small, architecture-friendly (poll on
  tab focus); the honest version of "live" (WebSockets rejected: metrics are slow-moving aggregates
  and the free-tier hosts sleep). Not yet built.
- **Live vehicle map (via SSE)** — the genuinely real-time, fast-moving layer; a separate feature from
  reliability analysis. Only if the live-tracking angle is ever wanted (would need an always-on host).

## Decisions still open
- ~~Raw-snapshot retention vs. event-only storage.~~ **Resolved (2026-12-16): keep raw for a window
  (`npm run prune`, RETENTION_DAYS default 90); persist a daily reliability summary before pruning =
  documented follow-up so long-term trends survive without keeping every row.**
- Prototype scope (likely one rail line + a few bus routes first).
- ~~Repo name / framing~~ **Resolved (2026-12-15): renamed to `transit-reliability-platform`**
  (agency-neutral; matches the package name). DART/DFW is now an optional future adapter, not the framing.
