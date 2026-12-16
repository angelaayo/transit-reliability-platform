/**
 * Typed readers over the reliability metric views (migration 004). The SQL does
 * the aggregation and coverage flagging; this module shapes the results for TS.
 * See METHODOLOGY.md for what each number means and its limitations.
 */
import type { Pool, PoolClient } from "pg";

export type TodBand = "night" | "am_peak" | "midday" | "pm_peak" | "evening";

/** Common shape of every reliability aggregate. */
export interface ReliabilityStats {
  agency: string;
  routeId: string;
  /** Observed arrivals behind this number (origin stop excluded). */
  sampleSize: number;
  onTimeN: number;
  /** On-time performance %, 0–100. */
  otpPct: number;
  /** Median delay, seconds (positive = late). */
  p50DelaySecs: number;
  /** 90th-percentile delay, seconds — the bad tail. */
  p90DelaySecs: number;
  /** true when sampleSize < 20: treat the number as indicative, not confident. */
  lowCoverage: boolean;
}

export interface RouteReliability extends ReliabilityStats {
  earlyN: number;
  lateN: number;
}

export interface RouteTodReliability extends ReliabilityStats {
  todBand: TodBand;
}

export interface RouteDowReliability extends ReliabilityStats {
  /** ISO day of week: 1 = Monday … 7 = Sunday. */
  dow: number;
}

export interface StopReliability extends ReliabilityStats {
  stopId: string;
}

type DB = Pool | PoolClient;

function num(v: string | number | null): number {
  return v === null ? 0 : Number(v);
}

function baseStats(r: Record<string, unknown>): ReliabilityStats {
  return {
    agency: r.agency as string,
    routeId: r.route_id as string,
    sampleSize: num(r.sample_size as string),
    onTimeN: num(r.on_time_n as string),
    otpPct: num(r.otp_pct as string),
    p50DelaySecs: num(r.p50_delay_s as string),
    p90DelaySecs: num(r.p90_delay_s as string),
    lowCoverage: r.low_coverage as boolean,
  };
}

/**
 * Route-level headline reliability, worst on-time performance first.
 * Reads the materialized view; call refreshRouteReliability() after new data.
 */
export async function getRouteReliability(
  db: DB,
  opts: { agency?: string; includeLowCoverage?: boolean } = {},
): Promise<RouteReliability[]> {
  const where: string[] = [];
  const params: string[] = [];
  let p = 1;
  if (opts.agency !== undefined) {
    where.push(`agency = $${p++}`);
    params.push(opts.agency);
  }
  if (opts.includeLowCoverage !== true) {
    where.push(`low_coverage = false`);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const { rows } = await db.query(
    `SELECT * FROM mv_reliability_by_route ${whereSql} ORDER BY otp_pct ASC, sample_size DESC`,
    params,
  );
  return rows.map((r) => ({
    ...baseStats(r),
    earlyN: num(r.early_n),
    lateN: num(r.late_n),
  }));
}

export async function getReliabilityByTimeOfDay(
  db: DB,
  opts: { agency?: string; routeId?: string } = {},
): Promise<RouteTodReliability[]> {
  const { where, params } = routeFilter(opts);
  const { rows } = await db.query(
    `SELECT * FROM v_reliability_by_route_tod ${where} ORDER BY route_id, tod_band`,
    params,
  );
  return rows.map((r) => ({ ...baseStats(r), todBand: r.tod_band as TodBand }));
}

export async function getReliabilityByDayOfWeek(
  db: DB,
  opts: { agency?: string; routeId?: string } = {},
): Promise<RouteDowReliability[]> {
  const { where, params } = routeFilter(opts);
  const { rows } = await db.query(
    `SELECT * FROM v_reliability_by_dow ${where} ORDER BY route_id, dow`,
    params,
  );
  return rows.map((r) => ({ ...baseStats(r), dow: num(r.dow) }));
}

export async function getStopReliability(
  db: DB,
  opts: { agency?: string; routeId?: string } = {},
): Promise<StopReliability[]> {
  const { where, params } = routeFilter(opts);
  const { rows } = await db.query(
    `SELECT * FROM v_reliability_by_stop ${where} ORDER BY otp_pct ASC`,
    params,
  );
  return rows.map((r) => ({ ...baseStats(r), stopId: r.stop_id as string }));
}

/** Rebuild the materialized route summary after new observations are stored. */
export async function refreshRouteReliability(db: DB): Promise<void> {
  // CONCURRENTLY needs the unique index (created in migration 004) and cannot
  // run in a transaction; fall back to a plain refresh if that fails.
  try {
    await db.query("REFRESH MATERIALIZED VIEW CONCURRENTLY mv_reliability_by_route");
  } catch {
    await db.query("REFRESH MATERIALIZED VIEW mv_reliability_by_route");
  }
}

function routeFilter(opts: { agency?: string; routeId?: string }): {
  where: string;
  params: string[];
} {
  const clauses: string[] = [];
  const params: string[] = [];
  let p = 1;
  if (opts.agency !== undefined) {
    clauses.push(`agency = $${p++}`);
    params.push(opts.agency);
  }
  if (opts.routeId !== undefined) {
    clauses.push(`route_id = $${p++}`);
    params.push(opts.routeId);
  }
  return { where: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "", params };
}
