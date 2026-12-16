/**
 * Catalog readers: the reference data the API needs alongside metrics -- which
 * agencies we hold data for, and the routes in an agency's latest schedule.
 */
import type { Pool, PoolClient } from "pg";

type DB = Pool | PoolClient;

export interface Agency {
  agency: string;
  name: string;
  timezone: string;
}

export interface Route {
  routeId: string;
  shortName: string | null;
  longName: string | null;
  routeType: number;
  color: string | null;
}

/** Agencies we have at least one loaded schedule for. */
export async function getAgencies(db: DB): Promise<Agency[]> {
  const { rows } = await db.query(
    `select distinct on (fv.agency)
        fv.agency, a.agency_name as name, a.agency_timezone as timezone
     from feed_version fv
     join agency a on a.feed_version_id = fv.id
     order by fv.agency, fv.id desc`,
  );
  return rows.map((r) => ({
    agency: r.agency as string,
    name: r.name as string,
    timezone: r.timezone as string,
  }));
}

/** Routes in the agency's most recently imported schedule. */
export async function getRoutes(db: DB, agency: string): Promise<Route[]> {
  const { rows } = await db.query(
    `select route_id, route_short_name, route_long_name, route_type, route_color
     from routes
     where feed_version_id = (
        select id from feed_version where agency = $1 order by id desc limit 1
     )
     order by route_id`,
    [agency],
  );
  return rows.map((r) => ({
    routeId: r.route_id as string,
    shortName: (r.route_short_name as string | null) ?? null,
    longName: (r.route_long_name as string | null) ?? null,
    routeType: Number(r.route_type),
    color: (r.route_color as string | null) ?? null,
  }));
}
