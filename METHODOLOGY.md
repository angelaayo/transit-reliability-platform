# Reliability methodology

How this project turns raw GPS observations into reliability numbers — and, just as important, what
those numbers can and cannot claim. The guiding rule (from `CLAUDE.md`): **never present an estimate
or a prediction as a confirmed fact, and never let a convenient metric outrun the data.**

## Inputs

- **Schedule (GTFS static):** what *should* happen — scheduled arrival time per trip per stop.
- **Observations (GTFS-Realtime vehicle positions):** what we *saw* — a bus's position, trip, current
  stop, and status, sampled about every 15 seconds. **Trip updates (predictions) are never used in a
  reliability number;** at most they could be evaluated separately and clearly labelled as predictions.

## From snapshots to an arrival

A vehicle-position feed never logs "bus arrived at 15:07." It reports, every ~15s, where the bus is
and whether it is `STOPPED_AT` / `INCOMING_AT` / `IN_TRANSIT_TO` a stop. So one real arrival shows up
as several snapshots.

**Definition — observed arrival:** the *earliest* observation in which the bus is `STOPPED_AT` a given
stop on a given trip and service date. That first-stopped sample is our best estimate of when it
arrived.

**Limitation:** the arrival time is an **estimate**, accurate only to the polling cadence (~15s). A bus
could have arrived up to ~15s before we first saw it stopped. Every downstream number inherits this
±~15s floor; we do not claim sub-15s precision.

## Delay

**Definition:** `delay_seconds = observed_arrival − scheduled_arrival`. Positive = **late**, negative =
**early**. The scheduled time is converted from GTFS "seconds since service midnight" to a real instant
using the agency timezone (America/Chicago) with daylight-saving handled by Postgres; times ≥ 24:00:00
(after-midnight trips) are supported.

## On-time window

**Definition:** an arrival is **on time** when `−60s ≤ delay_seconds ≤ +300s` — i.e. up to 1 minute
early through 5 minutes late. Outside that it is **early** (`< −60s`) or **late** (`> +300s`).

**Why −1 / +5:** this mirrors the common North-American transit standard (e.g. many agencies report
OTP as roughly 1 minute early to 5 minutes late). It is a *stated choice*, not a law — the window is a
single constant and can be changed; all metrics recompute from it.

## Exclusions

- **Origin stop (`stop_sequence = 1`) is excluded from all metrics.** A bus often sits at its first
  stop laying over / staging before the trip begins, so its "delay" there is not a running-late signal.
  (Observed in real data: first-stop median ≈ −6.8 min "early" vs. mid-trip median ≈ +2 min.)
- Observations with no `trip_id`, or whose trip is not in the schedule, never enter the pipeline — we
  cannot compute a delay without a scheduled time.

## Aggregation dimensions

- **By route** (`mv_reliability_by_route`, materialized — the headline numbers).
- **By route × time-of-day band** (`v_reliability_by_route_tod`).
- **By route × day-of-week** (`v_reliability_by_dow`).
- **By route × stop** (`v_reliability_by_stop`).

**Time-of-day bands** use the *scheduled* local hour: `night` (00–05), `am_peak` (06–08),
`midday` (09–14), `pm_peak` (15–18), `evening` (19–23). **Day-of-week** uses the **service date**
(1 = Mon … 7 = Sun), so an after-midnight trip is counted on the service day it belongs to, not the
following calendar day.

## Reporting the distribution, not just an average

Each aggregate reports **p50** (median) and **p90** delay, plus the on-time / early / late split —
not only a mean. A single average hides the tail: a route can look "fine on average" while 10% of its
trips run badly late. The median resists outliers; p90 exposes the bad tail riders actually feel.

## Coverage & honesty

Every aggregate carries:

- `sample_size` — how many observed arrivals back the number.
- `low_coverage` — `true` when `sample_size < 20`.

Thin-data metrics are **flagged, not hidden and not dressed up as confident.** Until the collector has
run across many days, most numbers here are illustrative — the mechanism is what matters, and it will
sharpen as observations accumulate. A number is untrustworthy when its `sample_size` is small, when it
covers an unrepresentative window (e.g. one evening), or when coverage is uneven across the day; the
product must show sample size next to every figure so a reader can judge it.

## Refreshing

`mv_reliability_by_route` is a **materialized** view: it stores a snapshot and must be refreshed after
new observations land (`REFRESH MATERIALIZED VIEW CONCURRENTLY mv_reliability_by_route`, exposed as
`refreshRouteReliability()`), demonstrating the summary-table pattern for when live recomputation would
be too slow. The finer-slice views are plain views, computed on demand.
