/**
 * Tests the retention prune: observations older than the window are removed,
 * newer ones kept. Transaction + ROLLBACK; skips if no database.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";
import { pruneObservations } from "./retention.js";

const databaseUrl = process.env.DATABASE_URL ?? "postgres://transit:transit@localhost:5432/transit";
const pool = new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 2000 });

let dbUp = false;
try {
  await pool.query("select 1");
  dbUp = true;
} catch {
  dbUp = false;
}
after(async () => {
  await pool.end();
});
const skip = dbUp ? false : "database not reachable";

test("pruneObservations removes rows older than the window, keeps newer", { skip }, async () => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `insert into vehicle_observation (agency, feed_timestamp, captured_at, entity_id)
       values ('prune-test', 1, now() - interval '100 days', 'old'),
              ('prune-test', 2, now() - interval '1 day',   'new')`,
    );
    const removed = await pruneObservations(client, 90);
    assert.ok(removed >= 1, "at least the 100-day-old row removed");

    const { rows } = await client.query<{ entity_id: string }>(
      `select entity_id from vehicle_observation where agency = 'prune-test'`,
    );
    const ids = rows.map((r) => r.entity_id);
    assert.ok(ids.includes("new"), "recent row kept");
    assert.ok(!ids.includes("old"), "old row pruned");
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});

test("pruneObservations rejects a non-positive window", { skip }, async () => {
  await assert.rejects(() => pruneObservations(pool, 0));
});
