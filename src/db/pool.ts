import pg from "pg";
import { config } from "../config.js";

/**
 * A single shared connection pool for the whole process.
 *
 * Opening a new PostgreSQL connection per query is expensive (a TCP + auth
 * round-trip each time). A pool keeps a small set of connections open and hands
 * them out as needed, which is what every later part of the system (ingester,
 * collector, API) will use.
 *
 * Note on imports: the `pg` package is CommonJS, so we take its default export
 * and read `Pool` off it rather than using a named import.
 */
export const pool = new pg.Pool({ connectionString: config.databaseUrl });
