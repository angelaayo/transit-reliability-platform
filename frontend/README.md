# Transit Reliability — frontend

A small React + Vite + TypeScript dashboard for the reliability API (Iteration 6). Built for a
**rider deciding whether a route is dependable**: routes ranked worst-on-time-first, then a route
detail showing the delay distribution and when/where the route runs late — with sample size and a
"low data" flag always visible so nothing is overclaimed.

## Run it (dev)

```bash
# 1. backend (from the repo root) — needs the database up
npm run db:up
npm run api            # serves on http://127.0.0.1:3000

# 2. frontend (from this folder)
cd frontend
npm install            # first time only
npm run dev            # http://localhost:5173, proxies /api -> :3000
```

The Vite dev server proxies `/api/*` to the backend, so there is no CORS to configure. For a
deployed build, set `VITE_API_BASE` to the API's URL.

## Checks

```bash
npm run typecheck
npm run test           # Vitest + Testing Library (jsdom)
npm run build          # production bundle
```

## Design notes

- **Hand-drawn CSS bars, no charting library** — the distribution (early / on-time / late) and the
  time-of-day / day-of-week / stop breakdowns are simple proportional bars. Honest and light; avoids
  chart-junk.
- **No map.** The rider's question ("is this route dependable, when is it worst?") is answered by the
  route/time views; a stop map would be decoration here. Revisit if a planner view is added.
- **Types mirror the backend** (`src/api.ts` ↔ `../src/api/types.ts`), kept in sync by hand for now;
  a shared types package is a later refinement.
- Loading / empty / error states are handled at both the app and the route-detail level.
