/**
 * Ingest a static GTFS zip into the schedule schema.
 *
 * Usage:
 *   npm run ingest:static                     # download the agency's feed (AGENCY env)
 *   npm run ingest:static -- <path-to.zip>    # import a local zip
 *
 * Properties:
 *  - Idempotent: a zip whose bytes were already imported is skipped.
 *  - Atomic: everything loads inside ONE transaction tagged with the new
 *    feed_version; any failure rolls the whole import back.
 *  - Ordered: parents (routes, stops, trips) load before children so the
 *    composite foreign keys are satisfiable.
 */
import path from "node:path";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import type { PoolClient } from "pg";
import { pool } from "../db/pool.js";
import { config } from "../config.js";
import { getAdapter } from "../agencies.js";
import { GtfsArchive } from "../gtfs/archive.js";
import {
  optText,
  reqText,
  optInt,
  optFloat,
  gtfsTimeToSeconds,
  gtfsDateToISO,
} from "../gtfs/parse.js";

const PG_MAX_PARAMS = 60000; // stay safely under PostgreSQL's 65535-parameter limit

type Row = (string | number | null)[];
type RowMapper = (r: Record<string, string>) => Row;

/** Insert a batch of rows as a single multi-row INSERT. */
async function insertBatch(
  client: PoolClient,
  table: string,
  columns: readonly string[],
  rows: Row[],
): Promise<void> {
  if (rows.length === 0) return;
  const params: (string | number | null)[] = [];
  let p = 1;
  const tuples = rows.map((row) => `(${row.map(() => `$${p++}`).join(", ")})`);
  for (const row of rows) params.push(...row);
  await client.query(
    `INSERT INTO ${table} (${columns.join(", ")}) VALUES ${tuples.join(", ")}`,
    params,
  );
}

/** Stream an entry, map each record to a row, and insert in param-limited batches. */
async function loadTable(
  client: PoolClient,
  archive: GtfsArchive,
  entry: string,
  table: string,
  columns: readonly string[],
  map: RowMapper,
): Promise<number> {
  const batchRows = Math.max(1, Math.floor(PG_MAX_PARAMS / columns.length));
  let buffer: Row[] = [];
  let count = 0;
  for await (const record of archive.records(entry)) {
    buffer.push(map(record));
    if (buffer.length >= batchRows) {
      await insertBatch(client, table, columns, buffer);
      count += buffer.length;
      buffer = [];
    }
  }
  if (buffer.length > 0) {
    await insertBatch(client, table, columns, buffer);
    count += buffer.length;
  }
  return count;
}

async function ingest(zipPath: string): Promise<void> {
  console.log(`Reading ${zipPath} ...`);
  const archive = await GtfsArchive.open(zipPath);

  // Idempotency: have we already imported these exact bytes?
  const dup = await pool.query<{ id: string }>(
    "SELECT id FROM feed_version WHERE agency = $1 AND content_hash = $2",
    [config.agency, archive.contentHash],
  );
  if (dup.rows[0]) {
    console.log(`Already imported as feed_version id=${dup.rows[0].id}; nothing to do.`);
    return;
  }

  // feed_info.txt is a single optional row describing the feed window.
  let feedVersion: string | null = null;
  let feedStart: string | null = null;
  let feedEnd: string | null = null;
  if (archive.has("feed_info.txt")) {
    for await (const r of archive.records("feed_info.txt")) {
      feedVersion = optText(r.feed_version);
      feedStart = optText(r.feed_start_date) ? gtfsDateToISO(r.feed_start_date!) : null;
      feedEnd = optText(r.feed_end_date) ? gtfsDateToISO(r.feed_end_date!) : null;
      break;
    }
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const fv = await client.query<{ id: string }>(
      `INSERT INTO feed_version (agency, source_file, feed_version, feed_start, feed_end, content_hash)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [config.agency, path.basename(zipPath), feedVersion, feedStart, feedEnd, archive.contentHash],
    );
    const id = fv.rows[0]!.id;

    const counts: Record<string, number> = {};

    counts.agency = await loadTable(
      client,
      archive,
      "agency.txt",
      "agency",
      [
        "feed_version_id",
        "agency_id",
        "agency_name",
        "agency_url",
        "agency_timezone",
        "agency_lang",
        "agency_phone",
      ],
      (r) => [
        id,
        optText(r.agency_id) ?? "",
        reqText(r.agency_name, "agency_name"),
        optText(r.agency_url),
        reqText(r.agency_timezone, "agency_timezone"),
        optText(r.agency_lang),
        optText(r.agency_phone),
      ],
    );

    counts.routes = await loadTable(
      client,
      archive,
      "routes.txt",
      "routes",
      [
        "feed_version_id",
        "route_id",
        "agency_id",
        "route_short_name",
        "route_long_name",
        "route_type",
        "route_url",
        "route_color",
        "route_text_color",
      ],
      (r) => [
        id,
        reqText(r.route_id, "route_id"),
        optText(r.agency_id),
        optText(r.route_short_name),
        optText(r.route_long_name),
        reqInt(r.route_type, "route_type"),
        optText(r.route_url),
        optText(r.route_color),
        optText(r.route_text_color),
      ],
    );

    counts.stops = await loadTable(
      client,
      archive,
      "stops.txt",
      "stops",
      [
        "feed_version_id",
        "stop_id",
        "stop_code",
        "stop_name",
        "stop_desc",
        "stop_lat",
        "stop_lon",
        "zone_id",
        "location_type",
        "parent_station",
        "stop_timezone",
        "wheelchair_boarding",
      ],
      (r) => [
        id,
        reqText(r.stop_id, "stop_id"),
        optText(r.stop_code),
        optText(r.stop_name),
        optText(r.stop_desc),
        optFloat(r.stop_lat),
        optFloat(r.stop_lon),
        optText(r.zone_id),
        optInt(r.location_type),
        optText(r.parent_station),
        optText(r.stop_timezone),
        optInt(r.wheelchair_boarding),
      ],
    );

    counts.trips = await loadTable(
      client,
      archive,
      "trips.txt",
      "trips",
      [
        "feed_version_id",
        "trip_id",
        "route_id",
        "service_id",
        "trip_headsign",
        "direction_id",
        "block_id",
        "shape_id",
        "scheduled_trip_id",
        "trip_short_name",
        "wheelchair_accessible",
        "bikes_allowed",
      ],
      (r) => [
        id,
        reqText(r.trip_id, "trip_id"),
        reqText(r.route_id, "route_id"),
        reqText(r.service_id, "service_id"),
        optText(r.trip_headsign),
        optInt(r.direction_id),
        optText(r.block_id),
        optText(r.shape_id),
        optText(r.scheduled_trip_id),
        optText(r.trip_short_name),
        optInt(r.wheelchair_accessible),
        optInt(r.bikes_allowed),
      ],
    );

    counts.stop_times = await loadTable(
      client,
      archive,
      "stop_times.txt",
      "stop_times",
      [
        "feed_version_id",
        "trip_id",
        "stop_sequence",
        "arrival_secs",
        "departure_secs",
        "stop_id",
        "pickup_type",
        "drop_off_type",
        "shape_dist_traveled",
        "timepoint",
      ],
      (r) => [
        id,
        reqText(r.trip_id, "trip_id"),
        reqInt(r.stop_sequence, "stop_sequence"),
        gtfsTimeToSeconds(r.arrival_time),
        gtfsTimeToSeconds(r.departure_time),
        reqText(r.stop_id, "stop_id"),
        optInt(r.pickup_type),
        optInt(r.drop_off_type),
        optFloat(r.shape_dist_traveled),
        optInt(r.timepoint),
      ],
    );

    counts.calendar_dates = await loadTable(
      client,
      archive,
      "calendar_dates.txt",
      "calendar_dates",
      ["feed_version_id", "service_id", "date", "exception_type"],
      (r) => [
        id,
        reqText(r.service_id, "service_id"),
        gtfsDateToISO(reqText(r.date, "date")),
        reqInt(r.exception_type, "exception_type"),
      ],
    );

    await client.query("COMMIT");

    console.log(`\n✓ Imported feed_version id=${id} (agency=${config.agency})`);
    console.log(
      `  feed window: ${feedStart ?? "?"} → ${feedEnd ?? "?"} (version ${feedVersion ?? "?"})`,
    );
    for (const [table, n] of Object.entries(counts)) {
      console.log(`  ${table.padEnd(16)} ${n.toLocaleString()}`);
    }
  } catch (err) {
    await client.query("ROLLBACK");
    console.error(`\n✗ Import failed, rolled back: ${(err as Error).message}`);
    throw err;
  } finally {
    client.release();
  }
}

/** Required integer field; throws if empty or non-integer. */
function reqInt(value: string | undefined, field: string): number {
  const n = optInt(value);
  if (n === null) throw new Error(`Missing required GTFS integer field: ${field}`);
  return n;
}

/** Download the agency's static GTFS feed to a temp file; returns [path, cleanup]. */
async function downloadFeed(): Promise<[string, () => Promise<void>]> {
  const url = getAdapter(config.agency).gtfsStaticUrl;
  console.log(`Downloading ${config.agency} static GTFS from ${url} ...`);
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) throw new Error(`Download failed: HTTP ${res.status} ${res.statusText}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  const dir = await mkdtemp(path.join(tmpdir(), "gtfs-"));
  const zipPath = path.join(dir, `${config.agency}.zip`);
  await writeFile(zipPath, bytes);
  console.log(`Saved ${(bytes.length / 1e6).toFixed(1)} MB to ${zipPath}`);
  return [zipPath, () => rm(dir, { recursive: true, force: true })];
}

async function main(): Promise<void> {
  const argPath = process.argv[2];
  if (argPath) {
    await ingest(argPath);
    return;
  }
  const [zipPath, cleanup] = await downloadFeed();
  try {
    await ingest(zipPath);
  } finally {
    await cleanup();
  }
}

main()
  .then(() => pool.end())
  .catch((err: unknown) => {
    console.error(`Ingest failed: ${err instanceof Error ? err.message : String(err)}`);
    void pool.end();
    process.exitCode = 1;
  });
