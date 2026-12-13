import { test, after } from "node:test";
import assert from "node:assert/strict";
import { pool } from "./pool.js";

/**
 * The single Iteration 0 proof: the app can reach the database and get an
 * answer back. If this passes from a clean clone, the whole environment
 * (config → pool → running Postgres) is wired correctly.
 */
test("database is reachable and answers a trivial query", async () => {
  const result = await pool.query<{ ok: number }>("SELECT 1 AS ok");
  assert.equal(result.rows[0]?.ok, 1);
});

// Close the pool so the test process exits cleanly instead of hanging on an
// open connection.
after(async () => {
  await pool.end();
});
