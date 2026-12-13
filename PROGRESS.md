# Transit Reliability Platform (DFW-targeted)

_Last updated: 2026-12-12_

## What this project is
Analyze public-transit reliability: compare **scheduled** service (GTFS static) against
**observed** operations (GTFS-Realtime vehicle positions) to measure delays, on-time performance,
and reliability patterns. Design is **agency-agnostic**. We **start with Capital Metro (Austin, TX)**
because its data is fully open (no key) so we're never blocked; **DART (Dallas)** is kept as a
later adapter (access requested, pending) and remains the longer-term DFW ambition. Goal is a
well-engineered, interview-defensible project — see `CLAUDE.md` for how we work.

## Current phase
**Iteration 0 DONE — reproducible environment stands up and all checks pass. Next: Iteration 1.**
Sequence: instructions ✅ → feasibility ✅ → spike ✅ → stack ✅ → roadmap ✅ → **Iteration 0 ✅** →
Iteration 1 (static GTFS ingestion & schema). Build follows `development-roadmap.md`.

## Completed milestones
- Repo reset + renamed `angelaayo/DFW-Transport-Reliability` (private).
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
  typecheck/lint/format:check/test all PASS. Git re-initialized locally (not yet committed/pushed).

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
2. CapMetro realtime refresh cadence + any Socrata rate limits.
3. Active-vehicle counts (storage sizing).
4. DART access — awaiting reply to the request email (`docs/feasibility/dart-access-request-email.md`).

## Immediate next step
Iteration 0 ✅ (env stands up, all checks pass). **Next: Iteration 1 — static GTFS ingestion & schema.**
Design the relational schedule schema (feed-versioned), add a migration tool, build the GTFS zip
reader (BOM strip, ≥24:00 times → seconds-since-midnight, calendar_dates-only), load idempotently,
validate counts against the spike (~70 routes / 26k trips / 879k stop_times / 2.3k stops). Also
pending: first git commit (needs your OK).

## Decisions still open
- Raw-snapshot retention vs. event-only storage.
- Prototype scope (likely one rail line + a few bus routes first).
- Repo name / framing (currently `DFW-Transport-Reliability` though we start in Austin) — revisit.
