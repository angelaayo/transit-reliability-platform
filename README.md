# Transit Reliability Platform

![CI](https://github.com/angelaayo/transit-reliability-platform/actions/workflows/ci.yml/badge.svg)

Analyze public-transit **reliability** by comparing *scheduled* service (GTFS static) against
*observed* operations (GTFS-Realtime vehicle positions): on-time performance, delay frequency and
severity, and how reliability varies by route, stop, time of day, and day of week.

The design is **agency-agnostic** (one agency = one adapter). The first supported agency is
**Capital Metro (Austin, TX)**, whose feeds are fully open (no API key). DART (Dallas) is an optional
later adapter (its realtime feed is gated).

> **Measurement rule:** vehicle positions are *observations*; trip updates are *predictions*.
> Reliability is computed from observations only. What the numbers do and don't mean is spelled out
> in **[`METHODOLOGY.md`](./METHODOLOGY.md)** — read it before trusting a figure.

- **How we work / project rules:** [`CLAUDE.md`](./CLAUDE.md)
- **The plan:** [`development-roadmap.md`](./development-roadmap.md) · **Status:** [`PROGRESS.md`](./PROGRESS.md)
- **Methodology & limitations:** [`METHODOLOGY.md`](./METHODOLOGY.md) · **API:** [`API.md`](./API.md) · **MCP server:** [`MCP.md`](./MCP.md)
- **Frontend:** [`frontend/README.md`](./frontend/README.md)

## Architecture

```
GTFS static (schedule, a zip of CSVs)                 GTFS-Realtime (vehicle positions, protobuf)
            │                                                        │
   ingest:static  ──────────┐                              collect (poll ~15s) ──────┐
            │               ▼                                        │               ▼
            │        feed-versioned schedule tables          dedupe by feed timestamp
            │        (routes, trips, stop_times, …)          vehicle_observation (raw)
            └───────────────┴──────────────┬──────────────────────────┘
                                           ▼
                        v_stop_observation (match: observation → schedule, delay)
                                           ▼
                        v_stop_arrival (one arrival/stop) → reliability metrics
                        (mv_reliability_by_route + by time-of-day / day-of-week / stop)
                                           ▼
                           Fastify API  ───────────▶  React dashboard
```

Each stage is a separate, testable step; the matching/metrics layers are SQL views, so they are
always consistent with the raw data and the loaded schedule.

## Tech stack

- **Backend:** TypeScript on Node.js (≥ 24), PostgreSQL 17 (Docker), Fastify.
- **Frontend:** React + Vite + TypeScript (in [`frontend/`](./frontend/), its own package).
- **Dev tooling:** `tsx`, `tsc`, ESLint + Prettier, Node's built-in test runner; Vitest for the
  frontend. CI runs all of it against a real Postgres (`.github/workflows/ci.yml`).

## Quick start (full pipeline)

Prerequisites: **Node ≥ 24**, **Docker Desktop**.

```bash
npm install
cp .env.example .env          # defaults match docker-compose.yml

npm run db:up                 # start PostgreSQL (pinned, disposable)
npm run db:migrate            # create the schema + views

npm run ingest:static         # load the schedule (downloads the GTFS zip)
npm run collect               # poll live vehicle positions; Ctrl-C to stop
                              #   (or: COLLECT_MAX_SNAPSHOTS=3 npm run collect)

npm run api                   # serve the reliability API on :3000

# in another terminal — the dashboard
cd frontend && npm install && npm run dev   # http://localhost:5173
```

The collector resumes from the last stored snapshot after a restart and logs a warning if it detects
a coverage gap. Reliability numbers sharpen as it runs across more days.

## Scripts

| Script | What it does |
|--------|--------------|
| `npm run db:up` / `db:down` | Start / stop the local PostgreSQL container |
| `npm run db:migrate` | Apply SQL migrations (schema + views) |
| `npm run ingest:static` | Load the agency's GTFS schedule |
| `npm run collect` | Poll & store live vehicle positions (unattended-ready) |
| `npm run api` | Start the Fastify reliability API |
| `npm run mcp` | Start the MCP server (stdio) for AI agents — see [`MCP.md`](./MCP.md) |
| `npm run prune` | Delete observations older than `RETENTION_DAYS` (default 90) |
| `npm run typecheck` / `lint` / `format` / `test` | Checks (all run in CI) |

## Data sources & licenses

- **Capital Metro (Austin, TX)** via the Texas open-data portal (`data.texas.gov`) — GTFS static +
  GTFS-Realtime, fully open, no key. License permits derived products; no attribution required.
- GTFS-Realtime decoded with the official `gtfs-realtime-bindings`. See
  [`docs/feasibility/`](./docs/feasibility/) (local only) for the source investigation.

## Limitations

1. **Arrivals are estimates, not logged events** — inferred from ~15s-polled vehicle positions, so
   accurate only to ~15 seconds.
2. **Coverage varies** — a metric is only as good as the observations behind it; every figure carries
   a sample size and a `low_coverage` flag, and thin data is shown as indicative, not confident.
3. **Origin-stop delay is excluded** — buses lay over there, so it isn't a running-late signal.

If collection stops, the newest `feed_timestamp` stops advancing and the collector logs a stale/gap
warning; a viewer sees it in the coverage counts going flat.

## Project layout

```
src/
  config.ts, db/            env config + shared pool + migration runner
  gtfs/, ingest/            GTFS parsing + static schedule loader
  realtime/                 feed decode, collector, observation extract/insert
  match? (views)            matching + metrics live in migrations/*.sql
  metrics/                  typed readers over the metric views
  api/                      Fastify server, routes, shared types
  catalog.ts                agencies / routes readers
  ops/                      retention (prune) policy
migrations/                 numbered SQL (schema, matching view, metrics)
frontend/                   React + Vite dashboard (own package)
docs/                       briefs & feasibility (local only, not pushed)
```
