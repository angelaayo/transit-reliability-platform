# Transit Reliability Platform

Analyze public-transit **reliability** by comparing *scheduled* service (GTFS static) against
*observed* operations (GTFS-Realtime vehicle positions): on-time performance, delay frequency and
severity, and how reliability varies by route, stop, time of day, and day of week.

The design is **agency-agnostic** (one agency = one adapter). The first supported agency is
**Capital Metro (Austin, TX)**, whose feeds are fully open (no API key). DART (Dallas) is planned as
a later adapter.

- **How we work / project rules:** [`CLAUDE.md`](./CLAUDE.md)
- **The plan:** [`development-roadmap.md`](./development-roadmap.md)
- **Current status:** [`PROGRESS.md`](./PROGRESS.md)
- **Feasibility findings:** [`docs/feasibility/`](./docs/feasibility/)

> **Measurement rule:** vehicle positions are *observations*; trip updates are *predictions*.
> Reliability is computed from observations only.

## Tech stack

- **Language:** TypeScript on Node.js (≥ 24)
- **Database:** PostgreSQL 17 (run locally in Docker)
- **Dev tooling:** `tsx` (run TS directly), `tsc` (type-check), ESLint + Prettier, Node's built-in
  test runner (`node:test`)

## Quick start

Prerequisites: **Node ≥ 24**, **Docker Desktop**.

```bash
# 1. Install dependencies
npm install

# 2. Create your local env file (defaults match docker-compose.yml)
cp .env.example .env

# 3. Start PostgreSQL (disposable, version-pinned container)
npm run db:up

# 4. Verify everything is wired up
npm run typecheck   # type-check with tsc
npm run lint        # ESLint
npm test            # proves the app can reach the database
```

Stop the database with `npm run db:down` (data persists in a named Docker volume).

## Scripts

| Script | What it does |
|--------|--------------|
| `npm run typecheck` | Type-check the project (`tsc --noEmit`) |
| `npm run lint` | Lint with ESLint (`npm run lint:fix` to auto-fix) |
| `npm run format` | Format with Prettier (`npm run format:check` to verify only) |
| `npm test` | Run the test suite (`node:test`) |
| `npm run db:up` / `db:down` | Start / stop the local PostgreSQL container |

## Project layout

```
src/
  config.ts            # env-driven configuration (fails loudly if misconfigured)
  db/
    pool.ts            # shared PostgreSQL connection pool
    connection.test.ts # proves the DB is reachable
docker-compose.yml     # pinned PostgreSQL for local development
docs/                  # briefs and feasibility findings
```
