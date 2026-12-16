-- 004: reliability metrics.
--
-- Builds three layers on top of the matching view (003):
--   1. v_stop_arrival       -- collapse the ~15s snapshots into ONE observed
--                              arrival per (trip, service_date, stop).
--   2. mv_reliability_by_route -- MATERIALIZED route-level summary (the headline
--                              numbers; refresh after new data lands).
--   3. v_reliability_by_*    -- finer slices (time-of-day, day-of-week, stop).
--
-- Methodology (see METHODOLOGY.md for the full rationale):
--   * arrival = EARLIEST observation we saw STOPPED_AT the stop (best estimate of
--     when the bus got there; accurate to the ~15s polling cadence).
--   * delay_seconds = observed - scheduled; positive = late.
--   * on-time WINDOW = -60s (1 min early) .. +300s (5 min late), inclusive.
--   * the ORIGIN stop (stop_sequence = 1) is excluded from metrics: buses lay
--     over / stage there, so its "delay" is not a running-late signal.
--   * time-of-day band uses the SCHEDULED local hour; day-of-week uses the
--     SERVICE DATE, so an after-midnight (24:00:00+) trip is attributed to the
--     service day it belongs to, not the following calendar day.
--   * every aggregate carries sample_size and a low_coverage flag; thin data is
--     flagged, never hidden or presented as confident.

-- 1. one observed arrival per stop --------------------------------------------
create view v_stop_arrival as
select distinct on (agency, service_date, trip_id, stop_sequence)
    agency,
    service_date,
    trip_id,
    route_id,
    direction_id,
    stop_sequence,
    stop_id,
    (stop_sequence = 1)                                     as is_origin,
    scheduled_arrival_secs,
    scheduled_arrival,
    actual_time,
    delay_seconds,
    case
        when delay_seconds < -60 then 'early'
        when delay_seconds > 300 then 'late'
        else 'on_time'
    end                                                     as on_time_status,
    (floor(scheduled_arrival_secs / 3600.0)::int % 24)      as sched_hour,
    case
        when (floor(scheduled_arrival_secs / 3600.0)::int % 24) < 6 then 'night'
        when (floor(scheduled_arrival_secs / 3600.0)::int % 24) < 9 then 'am_peak'
        when (floor(scheduled_arrival_secs / 3600.0)::int % 24) < 15 then 'midday'
        when (floor(scheduled_arrival_secs / 3600.0)::int % 24) < 19 then 'pm_peak'
        else 'evening'
    end                                                     as tod_band,
    extract(isodow from service_date)::int                  as dow  -- 1=Mon .. 7=Sun
from v_stop_observation
where status = 'STOPPED_AT'
  and delay_seconds is not null
-- earliest sample at the stop = the arrival
order by agency, service_date, trip_id, stop_sequence, feed_timestamp asc;

-- a reusable reliability-aggregate macro is not available in plain SQL, so the
-- same column list is repeated per grouping below. Keep them in sync.

-- 2. route-level summary (materialized -- the expensive headline numbers) ------
create materialized view mv_reliability_by_route as
select
    agency,
    route_id,
    count(*)                                                     as sample_size,
    count(*) filter (where on_time_status = 'on_time')           as on_time_n,
    count(*) filter (where on_time_status = 'early')             as early_n,
    count(*) filter (where on_time_status = 'late')              as late_n,
    round(100.0 * count(*) filter (where on_time_status = 'on_time') / count(*), 1) as otp_pct,
    round((percentile_cont(0.5) within group (order by delay_seconds))::numeric, 0) as p50_delay_s,
    round((percentile_cont(0.9) within group (order by delay_seconds))::numeric, 0) as p90_delay_s,
    (count(*) < 20)                                              as low_coverage
from v_stop_arrival
where not is_origin
group by agency, route_id;

create unique index mv_reliability_by_route_pk
    on mv_reliability_by_route (agency, route_id);

-- 3. finer slices (plain views) -----------------------------------------------
create view v_reliability_by_route_tod as
select
    agency,
    route_id,
    tod_band,
    count(*)                                                     as sample_size,
    count(*) filter (where on_time_status = 'on_time')           as on_time_n,
    round(100.0 * count(*) filter (where on_time_status = 'on_time') / count(*), 1) as otp_pct,
    round((percentile_cont(0.5) within group (order by delay_seconds))::numeric, 0) as p50_delay_s,
    round((percentile_cont(0.9) within group (order by delay_seconds))::numeric, 0) as p90_delay_s,
    (count(*) < 20)                                              as low_coverage
from v_stop_arrival
where not is_origin
group by agency, route_id, tod_band;

create view v_reliability_by_dow as
select
    agency,
    route_id,
    dow,
    count(*)                                                     as sample_size,
    count(*) filter (where on_time_status = 'on_time')           as on_time_n,
    round(100.0 * count(*) filter (where on_time_status = 'on_time') / count(*), 1) as otp_pct,
    round((percentile_cont(0.5) within group (order by delay_seconds))::numeric, 0) as p50_delay_s,
    round((percentile_cont(0.9) within group (order by delay_seconds))::numeric, 0) as p90_delay_s,
    (count(*) < 20)                                              as low_coverage
from v_stop_arrival
where not is_origin
group by agency, route_id, dow;

create view v_reliability_by_stop as
select
    agency,
    route_id,
    stop_id,
    count(*)                                                     as sample_size,
    count(*) filter (where on_time_status = 'on_time')           as on_time_n,
    round(100.0 * count(*) filter (where on_time_status = 'on_time') / count(*), 1) as otp_pct,
    round((percentile_cont(0.5) within group (order by delay_seconds))::numeric, 0) as p50_delay_s,
    round((percentile_cont(0.9) within group (order by delay_seconds))::numeric, 0) as p90_delay_s,
    (count(*) < 20)                                              as low_coverage
from v_stop_arrival
where not is_origin
group by agency, route_id, stop_id;
