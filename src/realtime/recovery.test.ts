/**
 * Tests the collector's restart-recovery reader (getLastFeedTimestamp): after a
 * restart the collector must resume from the newest stored snapshot. Runs in a
 * transaction that is ROLLed BACK; skips if no database is reachable.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";
import { getLastFeedTimestamp } from "./observations.js";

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

test("getLastFeedTimestamp returns the newest stored snapshot, else null", { skip }, async () => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    assert.equal(
      await getLastFeedTimestamp(client, "recovery-test"),
      null,
      "null when nothing stored",
    );

    for (const [i, ts] of [1000, 3000, 2000].entries()) {
      await client.query(
        `insert into vehicle_observation (agency, feed_timestamp, captured_at, entity_id)
         values ('recovery-test', $1, now(), $2)`,
        [ts, `e${i}`],
      );
    }
    assert.equal(
      await getLastFeedTimestamp(client, "recovery-test"),
      3000,
      "returns the max feed timestamp",
    );
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});
