# Reliability API

A small, typed HTTP API (Fastify) that serves the reliability metrics from Iteration 4. It reads the
**pre-aggregated views**, never raw observations, so responses are cheap and consistent. Response and
error shapes are defined in `src/api/types.ts` and shared with the frontend.

Run it: `npm run api` (listens on `API_HOST`/`API_PORT`, default `127.0.0.1:3000`). The database must
be up (`npm run db:up`).

## Conventions

- **Success** → `{ "data": [...], "meta": { "count": N, ... } }`.
- **Error** → `{ "error": { "message": "...", "statusCode": N } }`. Internal errors never leak; 5xx
  is reported as a generic message.
- **Honesty** → list `meta` includes `lowCoverageCount`: how many returned rows are `lowCoverage`
  (sample_size < 20) and should be shown as indicative, not confident (see `METHODOLOGY.md`).
- **Validation** → query/path params are schema-validated; bad input returns `400`.

## Endpoints

| Method & path | Purpose |
| --- | --- |
| `GET /health` | Liveness: `{ "status": "ok" }`. |
| `GET /agencies` | Agencies we hold a schedule for. |
| `GET /agencies/:agency/routes` | Routes in the agency's latest schedule. |
| `GET /agencies/:agency/reliability/routes` | Route-level reliability (headline). Query: `includeLowCoverage` (bool, default `false`). |
| `GET /agencies/:agency/routes/:routeId/reliability/time-of-day` | Reliability by time-of-day band. |
| `GET /agencies/:agency/routes/:routeId/reliability/day-of-week` | Reliability by day of week (1=Mon…7=Sun). |
| `GET /agencies/:agency/reliability/stops` | Stop-level reliability. Query: `route`, `limit` (1–500, default 100), `offset` (default 0). |

A request for an agency with no loaded schedule returns `404`. A valid request that simply has no
matching data returns `200` with an empty `data` array.

## Example

```
GET /agencies/capmetro/reliability/routes?includeLowCoverage=true
```

```json
{
  "data": [
    {
      "agency": "capmetro",
      "routeId": "1",
      "sampleSize": 10,
      "onTimeN": 4,
      "earlyN": 1,
      "lateN": 5,
      "otpPct": 40,
      "p50DelaySecs": 124,
      "p90DelaySecs": 584,
      "lowCoverage": true
    }
  ],
  "meta": { "count": 1, "lowCoverageCount": 1 }
}
```

(Values illustrative — a single evening of observations; every row here is `lowCoverage`.)

## Notes / known simplifications

- Stop pagination currently fetches the route's stop rows and slices in-app. Stop counts per route
  are small, so this is fine; push `LIMIT`/`OFFSET` into SQL if volume grows.
- `reliability/routes` serves the **materialized** view; run the collector + `refreshRouteReliability`
  (or restart will not refresh it) so the headline numbers reflect the latest observations.
