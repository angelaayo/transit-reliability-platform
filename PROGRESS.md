# Transit Reliability Platform

_Last updated: 2026-12-15_

## What this project is
Analyze public-transit reliability: compare **scheduled** service (GTFS static) against
**observed** operations (GTFS-Realtime vehicle positions) to measure delays, on-time performance,
and reliability patterns. Design is **agency-agnostic**. We **start with Capital Metro (Austin, TX)**
because its data is fully open (no key) so we're never blocked. **DART (Dallas)** is an *optional*
future adapter (realtime gated; access request may never be answered) — a nice-to-have if access ever
comes, not a dependency. Goal is a well-engineered, interview-defensible project — see `CLAUDE.md`.

## Current phase
**Iteration 3 DONE — observations matched to the schedule (delay computed). Next: Iteration 4 (metrics).**
Sequence: … → roadmap ✅ → Iteration 0 ✅ → Iteration 1 ✅ → Iteration 2 ✅ → **Iteration 3 ✅** →
Iteration 4 (aggregate delays into reliability metrics). Build follows `development-roadmap.md`.

## Completed milestones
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
Iteration 3 ✅ (view matches observations → schedule, delay computed + tested). **Next: Iteration 4 —
reliability metrics.** Aggregate `delay_seconds` into on-time performance (define OTP window, e.g.
−1/+5 min), percentiles, and slices by route / stop / time-of-day / day-of-week; collapse the many
snapshots per stop into one observed arrival per (trip, service_date, stop); **exclude/downweight the
origin stop** (layover noise, see Iter 3 finding); likely a materialized summary table + typed readers
+ tests. Also pending: commit + push Iteration 3 (needs your OK; docs/ stays unpushed).

## Decisions still open
- Raw-snapshot retention vs. event-only storage.
- Prototype scope (likely one rail line + a few bus routes first).
- ~~Repo name / framing~~ **Resolved (2026-12-15): renamed to `transit-reliability-platform`**
  (agency-neutral; matches the package name). DART/DFW is now an optional future adapter, not the framing.
