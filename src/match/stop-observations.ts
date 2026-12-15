/**
 * Read the matching layer: each vehicle observation lined up against the
 * schedule it belongs to, with a computed delay. This is a thin, typed wrapper
 * over the `v_stop_observation` view (migration 003) -- the view does the join
 * and the DST-correct delay math; this module just shapes the result for TS.
 */
import type { Pool, PoolClient } from "pg";

export type VehicleStatus = "INCOMING_AT" | "STOPPED_AT" | "IN_TRANSIT_TO";

export interface StopObservation {
  agency: string;
  tripId: string;
  routeId: string;
  directionId: number | null;
  /** Service date (YYYY-MM-DD) the trip belongs to. */
  serviceDate: string;
  stopSequence: number;
  stopId: string;
  status: VehicleStatus | null;
  /** Scheduled time at this stop, in seconds since service midnight (local). */
  scheduledArrivalSecs: number | null;
  /** Scheduled time at this stop as an absolute instant. */
  scheduledArrival: Date | null;
  /** When we observed the bus at this stop (the feed's own clock). */
  actualTime: Date;
  feedTimestamp: number;
  /** actual - scheduled, in seconds. Positive = late, negative = early. */
  delaySeconds: number | null;
}

export interface StopObservationQuery {
  agency?: string;
  routeId?: string;
  /** Restrict to one status; most reliability work wants "STOPPED_AT". */
  status?: VehicleStatus;
  /** Restrict to one service date (YYYY-MM-DD). */
  serviceDate?: string;
  /**
   * Drop the origin stop (stop_sequence = 1), where a bus is often staged and
   * laying over rather than running -- its delay is misleading. Default false.
   */
  excludeFirstStop?: boolean;
  /** Max rows to return. */
  limit?: number;
}

/** A row as it comes back from Postgres (snake_case, driver-typed). */
interface Row {
  agency: string;
  trip_id: string;
  route_id: string;
  direction_id: number | null;
  service_date: Date;
  stop_sequence: number;
  stop_id: string;
  status: VehicleStatus | null;
  scheduled_arrival_secs: number | null;
  scheduled_arrival: Date | null;
  actual_time: Date;
  feed_timestamp: string;
  delay_seconds: string | null;
}

function toServiceDate(d: Date): string {
  // The driver returns a `date` column as a Date at local midnight; format the
  // calendar date without letting a timezone shift it.
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function mapRow(r: Row): StopObservation {
  return {
    agency: r.agency,
    tripId: r.trip_id,
    routeId: r.route_id,
    directionId: r.direction_id,
    serviceDate: toServiceDate(r.service_date),
    stopSequence: r.stop_sequence,
    stopId: r.stop_id,
    status: r.status,
    scheduledArrivalSecs: r.scheduled_arrival_secs,
    scheduledArrival: r.scheduled_arrival,
    actualTime: r.actual_time,
    // bigint columns arrive as strings; these are small enough for Number.
    feedTimestamp: Number(r.feed_timestamp),
    delaySeconds: r.delay_seconds === null ? null : Number(r.delay_seconds),
  };
}

/**
 * Query matched stop observations. Filters are optional and combine with AND;
 * results are ordered newest-first by feed timestamp.
 */
export async function getStopObservations(
  db: Pool | PoolClient,
  query: StopObservationQuery = {},
): Promise<StopObservation[]> {
  const where: string[] = [];
  const params: (string | number)[] = [];
  let p = 1;

  if (query.agency !== undefined) {
    where.push(`agency = $${p++}`);
    params.push(query.agency);
  }
  if (query.routeId !== undefined) {
    where.push(`route_id = $${p++}`);
    params.push(query.routeId);
  }
  if (query.status !== undefined) {
    where.push(`status = $${p++}`);
    params.push(query.status);
  }
  if (query.serviceDate !== undefined) {
    where.push(`service_date = $${p++}`);
    params.push(query.serviceDate);
  }
  if (query.excludeFirstStop === true) {
    where.push(`stop_sequence <> 1`);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
  let sql = `SELECT * FROM v_stop_observation ${whereSql} ORDER BY feed_timestamp DESC`;
  if (query.limit !== undefined) {
    sql += ` LIMIT $${p++}`;
    params.push(query.limit);
  }

  const result = await db.query<Row>(sql, params);
  return result.rows.map(mapRow);
}
