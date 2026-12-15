# Session handoff — resuming on another machine

_Written 2026-12-15 so that Claude Code (and Angela) can pick up cleanly on the laptop._
_Read this, then `PROGRESS.md` (detailed state) and `CLAUDE.md` (how we work)._

## Where we stopped

Iterations 0–3 are done and pushed (`main`, up to commit `748ce1d`). We just started
**Iteration 4 — reliability metrics** and are paused on **one design decision** before writing code.

### The open decision (answer this first)

We poll vehicle positions every ~15s, so a bus sitting at one stop appears in **several**
observation rows. Before computing any metric we must collapse those into **one observed arrival
per `(trip, service_date, stop)`**. The question is which timestamp represents "the arrival":

- **A — earliest `STOPPED_AT` (recommended):** when the bus first appeared stopped there. Closest
  to true arrival; accurate to the ~15s cadence.
- **B — median of the `STOPPED_AT` samples:** smoother but biased late (folds in dwell time).
- **C — last seen before departing:** measures departure, not arrival.

Claude recommended **A**. Angela had not yet confirmed. **Resume by confirming A/B/C.**

### Then the rest of Iteration 4

1. Collapse snapshots → one arrival per stop (per the decision above).
2. Define the on-time window (transit standard ≈ **−1 min early to +5 min late**).
3. Compute on-time %, delay percentiles, and slices by route / stop / hour-of-day / day-of-week.
4. **Exclude (or downweight) the origin stop** — Iteration 3 found first-stop delay is misleading
   because buses lay over/stage there (median ≈ −6.8 min "early"); mid-trip median ≈ +2 min is the
   credible signal.
5. Likely a materialized summary table + typed readers + tests. Follow `development-roadmap.md`.

## Laptop setup (one-time)

The code travels via git; **the database and its data do NOT** (Docker is machine-bound — containers
and the named volume live on each PC's disk, nothing is in any Docker account/cloud). So:

```bash
# 1. get the code
git clone https://github.com/angelaayo/transit-reliability-platform.git
cd transit-reliability-platform
npm install

# 2. environment — .env is NOT in git; recreate it:
#    DATABASE_URL=postgres://transit:transit@localhost:5432/transit
#    AGENCY=capmetro
#    (see src/config.ts for the full list of required vars)

# 3. database — install Docker Desktop first, then:
npm run db:up         # starts an identical but EMPTY postgres:17
npm run db:migrate    # applies migrations 001–003 (incl. the matching view)

# 4. get fresh data (the old 2,011 observations stay on the desktop):
npm run ingest:static # load the schedule
npm run collect        # poll live vehicle positions; Ctrl-C to stop,
                       #   or COLLECT_MAX_SNAPSHOTS=N npm run collect for a bounded run

# 5. sanity check
npm run typecheck && npm run lint && npm run format:check && npm test
```

## What does NOT travel via git (copy by hand if wanted)

- **`docs/`** — git-ignored by design (internal planning/feasibility, incl. DART email draft).
- **Claude's memory** (`~/.claude/.../memory/`) — machine-local. The important bits are already
  reflected in `CLAUDE.md`, so the laptop is fine without it.
- **The database contents** — recreate with the steps above (fresh observations, same schema).
- **This chat transcript** — local `.jsonl`; not needed if you read this file + `PROGRESS.md`.

## Standing workflow reminders (also in CLAUDE.md)

- Default **Learning mode**: explain as we go, keep Angela in the loop, get her nod before building
  on a decision.
- Approval required before any **git commit/push**, new dependency, or outward/hard-to-reverse action.
- **Never push `docs/`.** No AI co-author trailer on commits. Never commit `.env`.
- Data honesty: distinguish observed vs estimated vs predicted; never fabricate results/fields.
