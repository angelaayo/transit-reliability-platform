/**
 * Tests the matching layer end-to-end against a real Postgres: it seeds known
 * trips + observations, reads them back through getStopObservations (which goes
 * through the v_stop_observation view), and asserts the computed delay.
 *
 * The risky logic being verified is the DST-correct conversion of GTFS
 * "seconds since service midnight" into a real instant, so the cases span:
 *   - summer (CDT, UTC-5)
 *   - winter (CST, UTC-6)
 *   - an after-midnight trip (arrival_secs >= 86400, i.e. 24:00:00+)
 *
 * Everything runs inside one transaction and is ROLLed BACK, so the test leaves
 * the database untouched. If no database is reachable, the test is skipped.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";
import { getStopObservations } from "./stop-observations.js";

const databaseUrl = process.env.DATABASE_URL ?? "postgres://transit:transit@localhost:5432/transit";

const pool = new Pool({
  connectionString: databaseUrl,
  connectionTimeoutMillis: 2000,
});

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

test("delay math is DST-correct across CDT, CST, and after-midnight", { skip }, async () => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const { rows } = await client.query<{ id: string }>(
      `insert into feed_version (agency, source_file, feed_version, feed_start, feed_end, content_hash)
       values ('test-tz', 'test', 'test', '2026-01-01', '2027-01-01', 'test-hash')
       returning id`,
    );
    const fvId = rows[0]!.id;

    await client.query(
      `insert into agency (feed_version_id, agency_id, agency_name, agency_timezone)
       values ($1, 'T', 'Test', 'America/Chicago')`,
      [fvId],
    );
    await client.query(
      `insert into routes (feed_version_id, route_id, route_type) values ($1, 'R1', 3)`,
      [fvId],
    );
    await client.query(`insert into stops (feed_version_id, stop_id) values ($1, 'S1')`, [fvId]);

    // Each scenario: a trip + its scheduled stop + one STOPPED_AT observation.
    // scheduledSecs is seconds since service midnight (local).
    const scenarios = [
      // summer, CDT (UTC-5): 15:00 local = 20:00 UTC; observed 20:06 -> +360s
      {
        trip: "TRIP_CDT",
        serviceDate: "20260701",
        seq: 5,
        scheduledSecs: 54000,
        feedTs: Date.UTC(2026, 6, 1, 20, 6, 0) / 1000,
        expectDelay: 360,
        expectSched: Date.UTC(2026, 6, 1, 20, 0, 0),
      },
      // winter, CST (UTC-6): 09:00 local = 15:00 UTC; observed 14:58 -> -120s
      {
        trip: "TRIP_CST",
        serviceDate: "20261213",
        seq: 3,
        scheduledSecs: 32400,
        feedTs: Date.UTC(2026, 11, 13, 14, 58, 0) / 1000,
        expectDelay: -120,
        expectSched: Date.UTC(2026, 11, 13, 15, 0, 0),
      },
      // after-midnight: 25:30 local on the 12-13 service day = 01:30 CST on
      // 12-14 = 07:30 UTC; observed 07:35 -> +300s
      {
        trip: "TRIP_MID",
        serviceDate: "20261213",
        seq: 7,
        scheduledSecs: 91800,
        feedTs: Date.UTC(2026, 11, 14, 7, 35, 0) / 1000,
        expectDelay: 300,
        expectSched: Date.UTC(2026, 11, 14, 7, 30, 0),
      },
    ];

    let entity = 0;
    for (const s of scenarios) {
      await client.query(
        `insert into trips (feed_version_id, trip_id, route_id, service_id)
         values ($1, $2, 'R1', 'SVC')`,
        [fvId, s.trip],
      );
      await client.query(
        `insert into stop_times (feed_version_id, trip_id, stop_sequence, stop_id, arrival_secs, departure_secs)
         values ($1, $2, $3, 'S1', $4, $4)`,
        [fvId, s.trip, s.seq, s.scheduledSecs],
      );
      await client.query(
        `insert into vehicle_observation
           (agency, feed_timestamp, captured_at, entity_id, trip_id, route_id, start_date, current_stop_sequence, current_status)
         values ('test-tz', $1, now(), $2, $3, 'R1', $4, $5, 1)`,
        [s.feedTs, `e${entity++}`, s.trip, s.serviceDate, s.seq],
      );
    }

    const obs = await getStopObservations(client, { agency: "test-tz" });
    assert.equal(obs.length, 3, "all three scenarios should match the schedule");

    const byTrip = new Map(obs.map((o) => [o.tripId, o]));
    for (const s of scenarios) {
      const o = byTrip.get(s.trip);
      assert.ok(o, `${s.trip} should be present`);
      assert.equal(o.delaySeconds, s.expectDelay, `${s.trip} delay`);
      assert.equal(o.scheduledArrival?.getTime(), s.expectSched, `${s.trip} scheduled instant`);
      assert.equal(o.status, "STOPPED_AT", `${s.trip} status decode`);
    }

    // service_date should be the calendar date, unshifted by timezone.
    assert.equal(byTrip.get("TRIP_CDT")!.serviceDate, "2026-07-01");

    // filters combine with AND
    const filtered = await getStopObservations(client, {
      agency: "test-tz",
      routeId: "R1",
      status: "STOPPED_AT",
    });
    assert.equal(filtered.length, 3);
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});
