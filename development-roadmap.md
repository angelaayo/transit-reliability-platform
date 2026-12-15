# Development Roadmap — Transit Reliability Platform

_Last updated: 2026-12-12_

This roadmap plans the build from data exploration through a tested, documented, deployed
application. It is grounded in the DART feasibility investigation
(`docs/feasibility/dart-feasibility.md`) and the Capital Metro data spike (2026-12-12), and it
follows the collaboration principles in `CLAUDE.md`. It is a guide, not a contract — we adjust
when the data tells us something unexpected.

---

## 0. Context the roadmap assumes

**What we are measuring.** Transit *reliability*: how observed operations compare to the published
schedule — on-time performance, delay frequency and severity, and how these vary by route, stop,
time of day, and day of week.

**Data source (chosen).** Capital Metro, Austin TX — fully open GTFS feeds, no API key, so we are
never blocked. DART (Dallas) is kept as a future adapter (realtime access requested, pending). The
design is **agency-agnostic**: one agency = one adapter behind a shared core.

**Stack (chosen 2026-12-12).**
- **Language:** TypeScript / Node — one language across collector, API, and frontend.
- **Database:** PostgreSQL — relational joins, time-series storage, SQL aggregation. PostGIS
  deferred (the spike proved matching is a `trip_id` join, not a spatial problem).
- **Hosting:** local-first while building (Postgres in Docker); revisit always-on hosting at
  deployment.

**The one methodological rule that shapes everything** (confirmed in feasibility):
> **Vehicle positions are OBSERVATIONS. Trip updates are PREDICTIONS.**
> Reliability is computed from observations only. Predictions may be stored for comparison, never
> mixed into the reliability numbers.

**What the spike already proved** (de-risks Iterations 1–3):
- Realtime `trip_id` matches static `trip_id` **exactly, 1:1** → observed→scheduled matching is a
  database join, not a spatial-matching sub-project.
- `route_id` and `stop_id` from realtime join directly to the static tables.
- `current_stop_sequence` + `current_status` are populated → we can locate a vehicle on its trip.
- Static feed has **no `calendar.txt`** (calendar_dates-only service model), uses a BOM, and
  contains ~21k `arrival_time` values ≥ 24:00:00 (after-midnight trips).

---

## 1. High-level architecture (it evolves across iterations)

The architecture grows one box at a time. Nothing below is built before its iteration.

```
                        ┌─────────────────────────────────────────────┐
                        │                 PostgreSQL                   │
   static GTFS zip ───▶ │  static schedule   │  observations  │ metrics│
   (Iter 1)             │  (feed-versioned)  │  (timestamped) │ (aggs) │
                        └─────────▲──────────┴───────▲────────┴───▲────┘
                                  │                  │            │
                         ┌────────┴───────┐  ┌───────┴───────┐    │
   realtime .pb feeds ──▶│ static ingester│  │   collector   │    │
   (Iter 2)              │  (Iter 1)      │  │ (always-on,   │    │
                         └────────────────┘  │  Iter 2)      │    │
                                             └───────────────┘    │
                                  ┌──────────────────────────┐    │
                                  │ matching + normalization │────┘
                                  │ (Iter 3) → observed events│
                                  └──────────────────────────┘
                                             │
                                  ┌──────────┴───────────┐
                                  │ reliability metrics  │  (Iter 4)
                                  └──────────┬───────────┘
                                             │
                                  ┌──────────┴───────────┐
                                  │   backend HTTP API   │  (Iter 5)
                                  └──────────┬───────────┘
                                             │
                                  ┌──────────┴───────────┐
                                  │  frontend dashboard  │  (Iter 6)
                                  └──────────────────────┘
          (Iter 7 wraps all of it in tests, logging, deployment, and docs.)
```

**Agency-agnostic seam.** The *core* (schema, matching, metrics, API) is agency-neutral. Each
agency supplies an **adapter**: its feed URLs, any auth, and any quirks (timezone, feed conventions).
Capital Metro is the first adapter; DART and others slot in later without touching the core.

---

## 2. Iterations

Each iteration ends with something verifiable the next one builds on. Testing is built into every
iteration, not postponed. The template for each is the same, per the roadmap brief.

---

### Iteration 0 — Foundations & reproducible environment
_Status: feasibility ✅, spike ✅, stack ✅ — this iteration formalizes the scaffold._

**Objective.** Stand up a clean, reproducible TypeScript + Postgres project so every later
iteration has a trustworthy place to run. A learning project is only defensible if someone else
(or future-you) can `clone` and run it.

**Prerequisites.** None (feasibility and stack decisions are done).

**Technical concepts.**
- Reproducible environments: why "works on my machine" is a bug; Docker for Postgres so the DB
  version is pinned and disposable.
- TypeScript project setup: `tsconfig` strictness, module resolution, running TS in Node.
- Dependency discipline: lockfiles, and why we add libraries deliberately (per `CLAUDE.md`).
- Configuration & secrets: environment variables, `.env`, never committing credentials.
- Test harness and linting as day-one infrastructure, not an afterthought.

**Implementation tasks (ordered).**
1. Initialize the Node/TS project (package manager, `tsconfig`, scripts, `.gitignore`).
2. Add lint + formatter + a test runner; wire `lint`, `typecheck`, `test` scripts.
3. Add `docker-compose.yml` with a pinned Postgres; document `up`/`down`.
4. Add a config module that reads env vars (DB URL, agency selection) and fails loudly if missing.
5. Write one trivial "DB connectivity" test proving the app can reach Postgres.
6. Write `README` quick-start and keep `PROGRESS.md` current.

**Learning goals.** You can explain why the environment is reproducible, what each config value is
for, and run the whole toolchain (lint/typecheck/test) from a clean clone.

**Deliverables.** A repo that a newcomer can clone, `docker compose up`, and run a passing test
against a live Postgres.

**Validation / completion criteria.** `lint`, `typecheck`, and `test` all pass on a clean checkout;
the connectivity test is green; no secrets in git.

**Potential challenges.** Windows/Docker path and line-ending quirks; choosing a TS-run strategy
(compile vs. on-the-fly) without over-engineering.

**Reflection.** Why is a disposable, version-pinned database better than installing Postgres
globally? What belongs in config vs. code, and why?

**Contribution to the product.** Everything else runs here. No foundation, no trustworthy results.

---

### Iteration 1 — Static GTFS ingestion & relational schema
**Objective.** Turn the static GTFS zip into a well-modeled, queryable, **feed-versioned** relational
schema. This is the schedule — the "expected" side of every reliability comparison.

**Prerequisites.** Iteration 0.

**Technical concepts.**
- GTFS static as a relational model: `agency → routes → trips → stop_times → stops`, with
  `trips` linking `service_id` (calendar_dates) and `shape_id` (shapes).
- Relational schema design: primary/foreign keys, normalization, which columns we actually need.
- **Feed versioning:** a `feed_version` row per imported zip; every schedule row is tagged with it,
  so observations are later compared against the schedule *that was in effect that day*.
- Data-format traps confirmed in the spike: UTF-8 **BOM** on the first column; `arrival_time`/
  `departure_time` **≥ 24:00:00**; **no `calendar.txt`** (calendar_dates only).
- Storing GTFS times correctly: as **seconds since service midnight** (integer), not a clock time —
  this sidesteps the 24:00 problem and defers timezone conversion to query time.
- **Idempotent ingestion:** re-running an import must not duplicate data.

**Implementation tasks (ordered).**
1. Draft the schema (tables, keys, indexes) and review it together before writing migrations.
2. Add a migration tool and write the first migration (schedule tables + `feed_version`).
3. Build the zip reader: stream CSV, strip the BOM, type each column.
4. Normalize and load: parse GTFS times to integer seconds; attach the `feed_version`.
5. Make the loader idempotent (upsert or load-by-version) and transactional.
6. Add a post-load validation pass (row counts, referential integrity, time-range sanity).
7. Unit tests for the parsers (BOM, 24:00+ times, empty/edge rows).

**Learning goals.** You can explain the GTFS entity relationships, defend each schema decision,
explain why GTFS times are stored as seconds-since-midnight, and explain what feed versioning buys us.

**Deliverables.** An `ingest:static` command that loads a feed version into Postgres; the schema
migrations; parser unit tests; a short schema doc.

**Validation / completion criteria.** Loaded counts match the spike (≈70 routes, ≈26k trips,
≈879k stop_times, ≈2.3k stops); every `trip.route_id`/`stop_time.stop_id` resolves (no orphans);
re-running the import produces no duplicates; parser tests pass.

**Potential challenges.** `shape_dist_traveled`/`timepoint` optional fields; the 3.3M-row `shapes`
table (load it, but we may not need it yet — don't over-index prematurely); deciding how much of
the feed to model now vs. later.

**Reflection.** Why tag every schedule row with a feed version instead of just overwriting on each
import? What breaks in delay math if we store `25:10:00` as a normal timestamp?

**Contribution to the product.** Defines "scheduled service" — the baseline every reliability
metric is measured against.

---

### Iteration 2 — Realtime collection service (the data engine)
**Objective.** Continuously capture **vehicle-position observations** and persist them with
timestamps, surviving feed failures. This is the heart of the project — reliability needs a
*history* of observations, which only exists if we collect it ourselves.

**Prerequisites.** Iteration 1 (we store observations alongside the schedule).

**Technical concepts.**
- **Polling** a binary GTFS-Realtime protobuf feed: decode with official bindings, extract
  `trip_id`, `route_id`, `stop_id`, `current_stop_sequence`, `current_status`, position, timestamp.
- **Timestamps everywhere:** feed header timestamp vs. per-entity timestamp vs. our capture time —
  which one means what, and why we record our own.
- **Collection cadence tradeoffs:** short interval = better arrival precision but more volume and
  more load on the source; long interval = cheaper but blurs arrivals. The interval is a *measurement
  instrument* — it bounds how precisely we can ever know an arrival time.
- **Failure handling:** timeouts, non-200s, truncated/undecodable payloads, *stale* feeds (header
  timestamp not advancing); retries with backoff; never crash the loop on one bad poll.
- **Deduplication:** consecutive identical snapshots for a stationary vehicle — store transitions,
  not every heartbeat (open decision: raw-retention, see §5).
- **Persistence & backpressure:** batch inserts; the writer keeping up with the poller.
- **Observations vs. predictions:** we also *could* poll trip updates, but they are predictions and
  are kept in a separate table, clearly labeled, never fed into reliability.

**Implementation tasks (ordered).**
1. Build the feed client: fetch the `.pb`, decode, map to typed observation records.
2. Design the `vehicle_observation` table (indexes on `trip_id`+service date, `route_id`, time).
3. Build the poll loop with a configurable interval and graceful shutdown.
4. Add failure handling: timeouts, retries/backoff, staleness detection, structured logging.
5. Add snapshot dedupe / transition detection to control volume.
6. (Optional, labeled) capture trip updates into a separate `trip_update` table.
7. Tests against **saved real `.pb` fixtures** (including a truncated/garbage one and a stale one).

**Learning goals.** You can explain polling vs. streaming, which timestamp to trust and why, how
collection frequency limits achievable precision, and how the collector degrades (not dies) when the
feed misbehaves.

**Deliverables.** A `collector` process that runs continuously and writes timestamped observations;
failure/stale handling; fixture-based decode tests; a short operations note (how to start/stop,
what the logs mean).

**Validation / completion criteria.** Collector runs for an extended window writing plausible
observations (≈200–260 vehicles/snapshot per the spike); killing the network mid-run produces logged,
recovered errors — not a crash or corrupt rows; decode tests pass on good and bad fixtures.

**Potential challenges.** Choosing the interval before we know the feed's own refresh cadence
(open question #2 — measure it early); Socrata/host rate limits; storage growth; long-run stability
(memory, connection leaks).

**Reflection.** If we poll every 30s, what is the best-case error on an observed arrival time, and
why? What should happen to reliability data for a window where the feed was stale for 20 minutes?

**Contribution to the product.** Produces the observed history. Without this iteration there is
nothing to compare the schedule to.

---

### Iteration 3 — Matching & normalization: observations → scheduled trips
**Objective.** Convert the raw vehicle-position stream into clean, validated **observed stop events**
("vehicle on trip X was observed at stop Y at time T"), each matched to the correct scheduled stop.
This is where raw telemetry becomes analyzable truth.

**Prerequisites.** Iterations 1 and 2 (schedule + observations in the DB).

**Technical concepts.**
- **The join (de-risked by the spike):** `trip_id` → scheduled trip, keyed to the right
  **service date** and therefore the right **feed version**. GTFS-RT carries `start_date`; use it to
  pick the active feed version — do not assume "today's zip."
- **Deriving an arrival from position snapshots:** an observed arrival at a stop ≈ the first snapshot
  where the vehicle is `STOPPED_AT` that `current_stop_sequence` (or the `INCOMING_AT → STOPPED_AT`
  transition). Precision is bounded by the poll interval (ties back to Iter 2).
- **Service dates & timezone:** Austin is `America/Chicago` with **DST** — converting
  seconds-since-service-midnight to a wall-clock instant needs the service date *and* the correct
  offset. Getting this wrong silently poisons every delay number.
- **Validation rules (defensible, documented):** drop/flag stale observations, duplicates,
  trips not present in the active schedule (`schedule_relationship` ADDED/CANCELED), and
  out-of-order sequences.
- **Idempotent, reproducible derivation:** re-running the matcher on the same observations yields
  the same events.

**Implementation tasks (ordered).**
1. Define the `observed_stop_event` table (trip, stop, sequence, observed time, confidence/flags).
2. Implement feed-version/service-date resolution for each observation batch.
3. Implement arrival derivation from the status/sequence stream.
4. Implement timezone + service-midnight conversion with explicit DST handling.
5. Implement and **document** the validation rules; record *why* each row was dropped/flagged.
6. Produce a data-quality report (matched %, unmatched trips, flagged events).
7. Tests: known snapshot sequence → expected events; DST-boundary case; unscheduled-trip case.

**Learning goals.** You can explain how a position stream becomes an arrival event, why service date
drives feed-version selection, how DST can corrupt delay math, and defend each validation rule.

**Deliverables.** A `match`/`normalize` step producing `observed_stop_event` rows; a documented
validation-rules list; a data-quality report; tests including a DST boundary.

**Validation / completion criteria.** A high share of scheduled vehicles yield observed events;
unmatched/flagged rows are explained, not silently dropped; the DST-boundary test passes; re-running
is idempotent.

**Potential challenges.** Trips the vehicle starts mid-route (we never see earlier stops); vehicles
that skip/deadhead; snapshot gaps across a stop (arrival inferred, lower confidence); defining
"observed arrival" honestly when we only have periodic positions.

**Reflection.** Why does the *service date* (not the calendar date, not "now") decide which schedule
a trip is compared against? When we never observe a vehicle `STOPPED_AT` a stop, what can we honestly
claim about its arrival there?

**Contribution to the product.** Produces the clean observed-vs-scheduled pairs that every metric
is built from. This is the integrity layer.

---

### Iteration 4 — Reliability metrics & methodology
**Objective.** Define and compute reliability metrics from observed stop events — and document
exactly what the data can and cannot support. The brief is explicit: do not overpromise.

**Prerequisites.** Iteration 3.

**Technical concepts.**
- **Metric definitions:** schedule deviation (delay = observed − scheduled, signed), the on-time
  *window* (e.g. −1 / +5 min — a stated, defensible choice), on-time performance (OTP), delay
  distribution (not just the mean — p50/p90, early vs. late).
- **Aggregation dimensions:** by route, by stop, by time-of-day band, by day-of-week; and the
  interaction (a route's reliability at 5pm vs. 11am).
- **SQL aggregation & performance:** `GROUP BY`, window functions, and **materialized views** /
  summary tables for metrics that are expensive to recompute live.
- **Honesty about coverage:** a metric is only as good as the observations behind it — report sample
  size / coverage next to every number; suppress metrics with too little data.
- **Observations only:** predictions (trip updates) are never counted here; at most compared
  separately as "how good were the agency's predictions," clearly labeled.

**Implementation tasks (ordered).**
1. Write a short **methodology doc**: each metric's definition, the on-time window, exclusions.
2. Implement delay computation per observed stop event.
3. Implement aggregations (route / stop / time-of-day / day-of-week) as queries, then as
   materialized views/summary tables where needed.
4. Attach coverage/sample-size to every aggregate; implement a minimum-sample suppression rule.
5. Validate metrics against hand-computed spot checks on a small slice.
6. Tests for the delay and aggregation logic (including early vs. late sign, and 24:00+ trips).

**Learning goals.** You can define each metric precisely, justify the on-time window, explain why a
distribution beats an average, and state the limitations of the measurements out loud.

**Deliverables.** Metric tables/views; the methodology doc; coverage-aware aggregates; tests.

**Validation / completion criteria.** Computed metrics match hand calculations on a sample; metrics
with thin data are suppressed/flagged, not shown as confident; the methodology doc matches the code.

**Potential challenges.** Choosing the on-time window defensibly; after-midnight trips crossing the
day-of-week boundary; low-coverage routes; not letting a convenient metric outrun the data.

**Reflection.** Why report the delay *distribution* instead of a single average? What would make a
given reliability number untrustworthy, and how does the product communicate that?

**Contribution to the product.** This *is* the product's substance — the findings everything else
exists to communicate.

---

### Iteration 5 — Backend API
**Objective.** Expose the processed metrics through a typed, documented HTTP API so a frontend (or
anyone) can consume reliability data without touching the database.

**Prerequisites.** Iteration 4.

**Technical concepts.**
- API design: resource-oriented endpoints (routes, route reliability, stop reliability, time-of-day
  breakdowns), clear request/response shapes, pagination for large result sets.
- Typed contracts: sharing TypeScript types between API and client; validating inputs at the edge.
- Query efficiency: serving from the summary tables/views of Iter 4; indexing; avoiding N+1 and
  accidental full-table scans.
- Error handling & status codes; never leaking internal errors; consistent error shape.
- Keeping coverage/limitations in the payload so the frontend can show them honestly.

**Implementation tasks (ordered).**
1. Choose a minimal Node HTTP framework (justify it — small, typed, well-supported; not microservices).
2. Define endpoints and their response types.
3. Implement handlers backed by the metric views; add input validation and pagination.
4. Add consistent error handling and request logging.
5. Add API documentation (endpoint list + example responses).
6. Tests: endpoint behavior, DB interactions, bad-input and empty-result cases.

**Learning goals.** You can explain the API surface, why it serves from pre-aggregated data, how
inputs are validated, and how errors are handled consistently.

**Deliverables.** A running API with documented endpoints, shared types, and endpoint tests.

**Validation / completion criteria.** Endpoints return correct data matching direct SQL; bad input
yields clean 4xx; large results paginate; tests pass.

**Potential challenges.** Deciding aggregate-in-SQL vs. in-app; pagination/filter design; keeping
response types honest about coverage; not over-building endpoints the frontend won't use.

**Reflection.** Why serve from summary tables instead of computing metrics per request? What belongs
in the API layer vs. the database layer?

**Contribution to the product.** The bridge between the measured findings and the people who need them.

---

### Iteration 6 — Frontend & visualization
**Objective.** Build an interface that makes reliability findings understandable to a real user —
with filtering/exploration and visualization where it genuinely aids understanding.

**Prerequisites.** Iteration 5.

**Technical concepts.**
- **Identify the primary user first** (e.g., a rider deciding whether a route is dependable, or a
  planner spotting chronic trouble spots) — features follow from their needs, not vice versa.
- Communicating distributions and uncertainty visually (not just a single OTP number); always
  surfacing sample size / coverage so the UI doesn't overclaim.
- Filtering & exploration: by route, stop, time-of-day, day-of-week.
- Integrating with the API using the shared types; loading/empty/error states.
- Maps **only if** they improve understanding (e.g., stops colored by reliability) — not for show.

**Implementation tasks (ordered).**
1. Decide the primary user and sketch 2–3 core views before coding.
2. Scaffold the frontend; wire it to the API with shared types.
3. Build the core reliability view (route/stop, with distribution + coverage).
4. Add filtering/exploration controls.
5. Add a map or chart *where it earns its place*.
6. Handle loading/empty/error states; basic accessibility.
7. Component/integration tests for the key views and the API wiring.

**Learning goals.** You can state who the app is for, justify each view, explain how uncertainty is
shown, and explain the frontend↔backend integration.

**Deliverables.** A working dashboard integrated with the API; the stated primary-user definition;
frontend tests.

**Validation / completion criteria.** A user can answer a real reliability question end to end;
coverage/limitations are visible; empty/error states behave; tests pass.

**Potential challenges.** Not burying the finding in chart-junk; visualizing uncertainty honestly;
scope creep; whether a map adds enough to justify its cost (revisits the deferred-PostGIS decision).

**Reflection.** Who is this for, and what decision does it help them make? Where did you choose *not*
to visualize, and why?

**Contribution to the product.** Where the project's purpose becomes legible to its audience.

---

### Iteration 7 — Hardening, testing, deployment & documentation
**Objective.** Make the whole system robust, reproducible, deployed, and documented well enough to
demonstrate and defend. This is where "a working demo" becomes "a project."

**Prerequisites.** Iterations 1–6.

**Technical concepts.**
- End-to-end testing across ingest → collect → match → metric → API → UI.
- Resilience of long-running collection: what happens across restarts, outages, and gaps; monitoring
  and alerting basics; log hygiene.
- **Revisiting hosting:** reliable collection wants an always-on home — evaluate a managed Postgres +
  a hosted collector now that we know the real volume (this was the deferred local-first decision).
- Reproducible deployment; environment parity; data retention policy in practice.
- Technical writing: architecture, data sources & licenses, and the **methodology/limitations** doc
  that tells readers what the numbers do and don't mean.

**Implementation tasks (ordered).**
1. Add end-to-end tests and run them in CI (lint + typecheck + unit + e2e).
2. Harden the collector for unattended running (restart recovery, gap handling, monitoring).
3. Decide and implement hosting; deploy DB, collector, API, and frontend.
4. Implement the data-retention policy decided in §5.
5. Write the docs: architecture (final), data sources/licenses, methodology & limitations, run-book.
6. Prepare a demonstration (script + sample findings).

**Learning goals.** You can deploy the system reproducibly, explain its failure modes, and present
both the findings *and* their limitations to a technical audience.

**Deliverables.** A deployed application + backend; CI; the full documentation set; a demo.

**Validation / completion criteria.** A clean environment can be brought up from the docs; the
deployed collector runs unattended and recovers from an induced outage; CI is green; docs match the
built system.

**Potential challenges.** Hosting cost vs. always-on needs; CI with a real database; keeping docs in
sync; demoing honestly (showing coverage, not cherry-picked wins).

**Reflection.** What are the top three limitations of your reliability numbers, and how does the
project make them visible? If collection stopped for a day, how would a viewer know?

**Contribution to the product.** Turns the system into something trustworthy, runnable by others,
and defensible in an interview.

---

## 3. Milestones

- **M0 — Reproducible skeleton.** Clone → `docker compose up` → tests pass. _(Iter 0)_
- **M1 — Schedule in the database.** A feed version loads cleanly and queries correctly. _(Iter 1)_
- **M2 — Observations flowing.** Collector runs unattended and persists timestamped data. _(Iter 2)_
- **M3 — Clean observed events.** Matched, validated observed-vs-scheduled pairs exist. _(Iter 3)_
- **M4 — First defensible numbers.** Reliability metrics with coverage, plus methodology doc. _(Iter 4)_
- **M5 — Data served.** API exposes the metrics. _(Iter 5)_
- **M6 — Findings legible.** A user can explore reliability in the UI. _(Iter 6)_
- **M7 — Shipped & documented.** Deployed, tested end-to-end, documented, demo-ready. _(Iter 7)_

---

## 4. Dependencies between iterations

```
0 ─▶ 1 ─▶ 2 ─▶ 3 ─▶ 4 ─▶ 5 ─▶ 6 ─▶ 7
          │         ▲
          └─────────┘   (metrics' honesty depends on the collector's cadence choice)
```

- **1 and 2** both depend on **0**; **2** depends on **1** (observations are stored beside the schema).
- **3** needs both the schedule (1) and observations (2).
- **4** needs clean events (3); its achievable precision is bounded by the collector cadence set in **2**.
- **5** needs metrics (4); **6** needs the API (5).
- **7** hardens everything and is where the **local-first → hosting** decision is finally made.
- Testing is **not** a separate iteration — each one ships its own tests; **7** adds end-to-end and CI.

---

## 5. Decisions to keep open (resolve with evidence, not guesswork)

1. **Collector cadence.** Fix only after measuring Capital Metro's own feed refresh rate and any
   host/Socrata rate limits (open question #2). It directly bounds arrival precision.
2. **Raw-snapshot retention vs. event-only.** Keep raw `.pb`/snapshots (reprocessable, storage-heavy)
   or store only derived transitions/events (lean, less reprocessable)? Decide once we see real
   volume. Affects Iter 2 and the Iter 7 retention policy.
3. **Prototype breadth.** Start narrow — likely the one rail line (`550 MetroRail Red Line`) plus a
   few high-frequency bus routes — then widen. Confirm at Iter 3/4.
4. **On-time window.** The exact early/late thresholds — pick a defensible, documented value at Iter 4;
   state it everywhere it's used.
5. **Hosting.** Local-first for now; choose an always-on host at Iter 7 using real volume numbers.
6. **Map / PostGIS.** Deferred; reconsider only if Iter 6 shows a map genuinely aids understanding.
7. ~~**Repo name / framing.**~~ Resolved (2026-12-15): renamed to `transit-reliability-platform`
   (agency-neutral). DART is an optional future adapter if/when its realtime access ever comes through.

---

## 6. Guardrails carried from `CLAUDE.md`

- Let the **data** decide features; don't promise a metric the data can't support.
- Working foundation (ingest → store → measure) **before** a polished frontend.
- No microservices, brokers, distributed infra, or ML without a concrete justification.
- Build incrementally; every iteration leaves something verifiable.
- Testing throughout, not at the end.
- One agency = one adapter; the core stays agency-agnostic for DART/DCTA/others later.
