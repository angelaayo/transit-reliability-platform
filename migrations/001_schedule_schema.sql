-- Iteration 1: static GTFS schedule schema.
--
-- Every schedule table is scoped to a `feed_version`. GTFS ids (route_id,
-- trip_id, stop_id, ...) are only unique WITHIN one published feed, so the
-- primary keys are composite: (feed_version_id, <gtfs id>). This makes the
-- "compare against the schedule in effect on that date" rule structural — a
-- row cannot exist without its feed version.
--
-- GTFS clock times can exceed 24:00:00 (trips running past midnight belong to
-- the previous service day), so arrival/departure are stored as INTEGER
-- seconds-since-service-midnight, not as a time-of-day. Converting to a real
-- instant happens at query time using the service date + agency timezone.

-- One row per imported GTFS zip.
CREATE TABLE feed_version (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  agency       text        NOT NULL,              -- adapter key, e.g. 'capmetro'
  source_file  text        NOT NULL,              -- original zip filename
  feed_version text,                              -- feed_info.feed_version (may be absent)
  feed_start   date,                              -- feed_info.feed_start_date
  feed_end     date,                              -- feed_info.feed_end_date
  content_hash text        NOT NULL,              -- sha256 of the zip; dedupe re-imports
  imported_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (agency, content_hash)                   -- same bytes never imported twice
);

-- GTFS agency.txt. We read agency_timezone from here rather than hardcoding it.
CREATE TABLE agency (
  feed_version_id bigint NOT NULL REFERENCES feed_version(id) ON DELETE CASCADE,
  agency_id       text   NOT NULL,                -- may be '' when a feed has one agency
  agency_name     text   NOT NULL,
  agency_url      text,
  agency_timezone text   NOT NULL,
  agency_lang     text,
  agency_phone    text,
  PRIMARY KEY (feed_version_id, agency_id)
);

CREATE TABLE routes (
  feed_version_id  bigint  NOT NULL REFERENCES feed_version(id) ON DELETE CASCADE,
  route_id         text    NOT NULL,
  agency_id        text,
  route_short_name text,
  route_long_name  text,
  route_type       integer NOT NULL,
  route_url        text,
  route_color      text,
  route_text_color text,
  PRIMARY KEY (feed_version_id, route_id)
);

CREATE TABLE stops (
  feed_version_id     bigint NOT NULL REFERENCES feed_version(id) ON DELETE CASCADE,
  stop_id             text   NOT NULL,
  stop_code           text,
  stop_name           text,
  stop_desc           text,
  stop_lat            double precision,
  stop_lon            double precision,
  zone_id             text,
  location_type       smallint,
  parent_station      text,
  stop_timezone       text,
  wheelchair_boarding smallint,
  PRIMARY KEY (feed_version_id, stop_id)
);

CREATE TABLE trips (
  feed_version_id       bigint NOT NULL REFERENCES feed_version(id) ON DELETE CASCADE,
  trip_id               text   NOT NULL,
  route_id              text   NOT NULL,
  service_id            text   NOT NULL,
  trip_headsign         text,
  direction_id          smallint,
  block_id              text,
  shape_id              text,
  scheduled_trip_id     text,                      -- CapMetro-specific
  trip_short_name       text,
  wheelchair_accessible smallint,
  bikes_allowed         smallint,
  PRIMARY KEY (feed_version_id, trip_id),
  FOREIGN KEY (feed_version_id, route_id) REFERENCES routes(feed_version_id, route_id)
);

CREATE TABLE stop_times (
  feed_version_id     bigint  NOT NULL REFERENCES feed_version(id) ON DELETE CASCADE,
  trip_id             text    NOT NULL,
  stop_sequence       integer NOT NULL,
  arrival_secs        integer,                     -- seconds since service midnight; may exceed 86400
  departure_secs      integer,
  stop_id             text    NOT NULL,
  pickup_type         smallint,
  drop_off_type       smallint,
  shape_dist_traveled double precision,
  timepoint           smallint,
  PRIMARY KEY (feed_version_id, trip_id, stop_sequence),
  FOREIGN KEY (feed_version_id, trip_id) REFERENCES trips(feed_version_id, trip_id),
  FOREIGN KEY (feed_version_id, stop_id) REFERENCES stops(feed_version_id, stop_id)
);

CREATE TABLE calendar_dates (
  feed_version_id bigint   NOT NULL REFERENCES feed_version(id) ON DELETE CASCADE,
  service_id      text     NOT NULL,
  date            date     NOT NULL,
  exception_type  smallint NOT NULL,               -- 1 = service added, 2 = service removed
  PRIMARY KEY (feed_version_id, service_id, date)
);

-- Supporting indexes for the two most common access paths (route- and stop-level
-- lookups). Analytical indexes are deferred until the queries that need them
-- exist (Iteration 4), to avoid over-indexing before we know the workload.
CREATE INDEX idx_trips_route ON trips (feed_version_id, route_id);
CREATE INDEX idx_stop_times_stop ON stop_times (feed_version_id, stop_id);
