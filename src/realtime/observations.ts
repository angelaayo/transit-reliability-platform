/**
 * Turn a decoded GTFS-Realtime feed into vehicle-observation rows, and persist
 * them. Only entities that carry a vehicle position are kept (a feed can also
 * contain alerts or trip updates, which are not observations).
 */
import type { Pool, PoolClient } from "pg";
import type { FeedMessage } from "./feed.js";
import { toNumber } from "./feed.js";

export interface VehicleObservation {
  agency: string;
  feedTimestamp: number;
  capturedAt: Date;
  entityId: string;
  vehicleId: string | null;
  vehicleLabel: string | null;
  tripId: string | null;
  routeId: string | null;
  startDate: string | null;
  directionId: number | null;
  scheduleRelationship: number | null;
  currentStopSequence: number | null;
  stopId: string | null;
  currentStatus: number | null;
  latitude: number | null;
  longitude: number | null;
  bearing: number | null;
  speed: number | null;
  vehicleTimestamp: number | null;
}

export interface ExtractResult {
  /** The feed's own timestamp (unix seconds), or null if absent. */
  feedTimestamp: number | null;
  rows: VehicleObservation[];
}

/**
 * Extract observations from a decoded feed. Returns feedTimestamp separately so
 * the collector can dedupe by it even when there are no vehicle entities.
 * A feed with no timestamp yields no rows (we can't time or dedupe it).
 */
export function extractObservations(
  feed: FeedMessage,
  agency: string,
  capturedAt: Date,
): ExtractResult {
  const feedTimestamp = toNumber(feed.header?.timestamp);
  const rows: VehicleObservation[] = [];
  if (feedTimestamp === null) return { feedTimestamp, rows };

  for (const entity of feed.entity ?? []) {
    const v = entity.vehicle;
    if (!v) continue; // skip non-vehicle entities (alerts, trip updates)
    const trip = v.trip;
    const pos = v.position;
    rows.push({
      agency,
      feedTimestamp,
      capturedAt,
      entityId: entity.id ?? "",
      vehicleId: v.vehicle?.id ?? null,
      vehicleLabel: v.vehicle?.label ?? null,
      tripId: trip?.tripId ?? null,
      routeId: trip?.routeId ?? null,
      startDate: trip?.startDate ?? null,
      directionId: trip?.directionId ?? null,
      scheduleRelationship: trip?.scheduleRelationship ?? null,
      currentStopSequence: v.currentStopSequence ?? null,
      stopId: v.stopId ?? null,
      currentStatus: v.currentStatus ?? null,
      latitude: pos?.latitude ?? null,
      longitude: pos?.longitude ?? null,
      bearing: pos?.bearing ?? null,
      speed: pos?.speed ?? null,
      vehicleTimestamp: toNumber(v.timestamp),
    });
  }
  return { feedTimestamp, rows };
}

const COLUMNS = [
  "agency",
  "feed_timestamp",
  "captured_at",
  "entity_id",
  "vehicle_id",
  "vehicle_label",
  "trip_id",
  "route_id",
  "start_date",
  "direction_id",
  "schedule_relationship",
  "current_stop_sequence",
  "stop_id",
  "current_status",
  "latitude",
  "longitude",
  "bearing",
  "speed",
  "vehicle_timestamp",
] as const;

/**
 * Insert observations, skipping any (agency, feed_timestamp, entity_id) already
 * present (ON CONFLICT DO NOTHING) so re-persisting a snapshot is harmless.
 * Returns the number of rows actually inserted.
 */
export async function insertObservations(
  db: Pool | PoolClient,
  rows: VehicleObservation[],
): Promise<number> {
  if (rows.length === 0) return 0;
  const params: (string | number | Date | null)[] = [];
  let p = 1;
  const tuples = rows.map((r) => {
    const values = [
      r.agency,
      r.feedTimestamp,
      r.capturedAt,
      r.entityId,
      r.vehicleId,
      r.vehicleLabel,
      r.tripId,
      r.routeId,
      r.startDate,
      r.directionId,
      r.scheduleRelationship,
      r.currentStopSequence,
      r.stopId,
      r.currentStatus,
      r.latitude,
      r.longitude,
      r.bearing,
      r.speed,
      r.vehicleTimestamp,
    ];
    params.push(...values);
    return `(${values.map(() => `$${p++}`).join(", ")})`;
  });
  const result = await db.query(
    `INSERT INTO vehicle_observation (${COLUMNS.join(", ")})
     VALUES ${tuples.join(", ")}
     ON CONFLICT (agency, feed_timestamp, entity_id) DO NOTHING`,
    params,
  );
  return result.rowCount ?? 0;
}

/**
 * The newest stored feed timestamp for an agency, or null if none. The collector
 * reads this on startup so that after a restart it resumes from where it left
 * off (and can tell whether there was a coverage gap) instead of starting blind.
 */
export async function getLastFeedTimestamp(
  db: Pool | PoolClient,
  agency: string,
): Promise<number | null> {
  const { rows } = await db.query<{ max: string | null }>(
    `SELECT max(feed_timestamp) AS max FROM vehicle_observation WHERE agency = $1`,
    [agency],
  );
  const max = rows[0]?.max;
  return max === null || max === undefined ? null : Number(max);
}
