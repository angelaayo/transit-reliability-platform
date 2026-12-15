-- 003: the matching layer.
--
-- A VIEW (not a table): it stores nothing. Every time you query it, Postgres
-- joins each vehicle observation to the schedule it belongs to and computes how
-- far off it was. Because it is computed on demand, it is always in sync with
-- the raw observations and the loaded schedule.
--
-- One row per observation that is on a known, scheduled trip. Observations with
-- no trip_id (buses between trips) and observations whose trip_id is not in the
-- schedule (ADDED/unscheduled trips) simply do not appear -- we cannot measure a
-- delay without a scheduled time to compare against.
--
-- delay_seconds is the payoff:  actual - scheduled.  Positive = late, negative =
-- early. It is an ESTIMATE: a vehicle-position feed never logs an arrival event,
-- so we infer "when the bus was at this stop" from the feed timestamp, accurate
-- only to our ~15s polling cadence. Downstream code should usually filter to
-- status = 'STOPPED_AT', where the bus is physically at the stop.

create view v_stop_observation as
with matched as (
    select
        o.agency,
        o.trip_id,
        o.route_id,
        o.direction_id,
        to_date(o.start_date, 'YYYYMMDD')              as service_date,
        o.current_stop_sequence                        as stop_sequence,
        o.stop_id,
        o.current_status,
        o.feed_timestamp,
        fv.id                                          as feed_version_id,
        -- prefer scheduled arrival; fall back to departure when arrival is null
        coalesce(st.arrival_secs, st.departure_secs)   as scheduled_secs,
        fvz.tz
    from vehicle_observation o
    -- pick the schedule version that was IN EFFECT on this service date
    join feed_version fv
        on fv.agency = o.agency
       and to_date(o.start_date, 'YYYYMMDD') between fv.feed_start and fv.feed_end
    -- the agency's timezone for that version (one tz per feed version)
    join (
        select feed_version_id, min(agency_timezone) as tz
        from agency
        group by feed_version_id
    ) fvz on fvz.feed_version_id = fv.id
    -- the scheduled stop this observation is at: (version, trip, stop_sequence).
    -- joining stop_times also guarantees the trip exists in this schedule.
    join stop_times st
        on st.feed_version_id = fv.id
       and st.trip_id = o.trip_id
       and st.stop_sequence = o.current_stop_sequence
    where o.trip_id is not null
)
select
    agency,
    trip_id,
    route_id,
    direction_id,
    service_date,
    stop_sequence,
    stop_id,
    case current_status
        when 0 then 'INCOMING_AT'
        when 1 then 'STOPPED_AT'
        when 2 then 'IN_TRANSIT_TO'
    end                                                as status,
    scheduled_secs                                     as scheduled_arrival_secs,
    -- Turn "seconds since service midnight" (local) into a real UTC instant.
    -- GTFS defines these times relative to noon-minus-12h of the service day,
    -- which sidesteps DST ambiguity at midnight; `AT TIME ZONE` applies the
    -- agency's DST rules. make_interval handles times >= 24:00:00 (after-midnight
    -- trips) by rolling the seconds correctly into the next day.
    (
        ((service_date + time '12:00') at time zone tz)
        - interval '12 hours'
        + make_interval(secs => scheduled_secs)
    )                                                  as scheduled_arrival,
    to_timestamp(feed_timestamp)                       as actual_time,
    feed_timestamp,
    -- the payoff: positive = late, negative = early (seconds)
    feed_timestamp - extract(epoch from (
        ((service_date + time '12:00') at time zone tz)
        - interval '12 hours'
        + make_interval(secs => scheduled_secs)
    ))::bigint                                         as delay_seconds
from matched;
