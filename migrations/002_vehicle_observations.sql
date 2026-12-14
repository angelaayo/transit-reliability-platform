-- Iteration 2: raw GTFS-Realtime vehicle-position observations.
--
-- This is the OBSERVED history we build by polling the realtime feed. It is
-- deliberately NOT linked to the schedule (no feed_version_id): matching an
-- observation to its scheduled trip happens in Iteration 3, so a matching bug
-- can never corrupt the raw record here.
--
-- Vehicle positions are OBSERVATIONS. Trip updates (predictions) are a separate
-- concern and are not stored in this table.

CREATE TABLE vehicle_observation (
  id                    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  agency                text        NOT NULL,       -- adapter key, e.g. 'capmetro'

  feed_timestamp        bigint      NOT NULL,       -- feed header time (unix seconds): the snapshot's own clock
  captured_at           timestamptz NOT NULL,       -- OUR clock when the response arrived

  entity_id             text        NOT NULL,       -- FeedEntity.id (unique within one snapshot)
  vehicle_id            text,
  vehicle_label         text,

  trip_id               text,                       -- matched to the schedule in Iteration 3
  route_id              text,
  start_date            text,                       -- GTFS-RT service date (YYYYMMDD), kept raw
  direction_id          smallint,
  schedule_relationship smallint,                   -- 0 SCHEDULED, 1 ADDED, 2 UNSCHEDULED, 3 CANCELED

  current_stop_sequence integer,
  stop_id               text,
  current_status        smallint,                   -- 0 INCOMING_AT, 1 STOPPED_AT, 2 IN_TRANSIT_TO

  latitude              double precision,
  longitude             double precision,
  bearing               real,
  speed                 real,
  vehicle_timestamp     bigint,                     -- per-vehicle report time (unix seconds)

  -- One row per vehicle per snapshot. Lets the collector insert with
  -- ON CONFLICT DO NOTHING so a re-poll of the same snapshot is harmless.
  UNIQUE (agency, feed_timestamp, entity_id)
);

-- Access paths for Iteration 3 matching (by trip + service date) and for
-- time-range scans over a collection window.
CREATE INDEX idx_vobs_trip ON vehicle_observation (agency, trip_id, start_date);
CREATE INDEX idx_vobs_feed_ts ON vehicle_observation (agency, feed_timestamp);
