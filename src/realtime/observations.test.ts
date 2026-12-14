import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { decodeFeed, type FeedMessage } from "./feed.js";
import { extractObservations } from "./observations.js";

const FIXTURE = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "__fixtures__",
  "vehicle-positions.pb",
);

test("decodes a real feed fixture and extracts vehicle observations", () => {
  const bytes = new Uint8Array(readFileSync(FIXTURE));
  const feed = decodeFeed(bytes);
  const { feedTimestamp, rows } = extractObservations(feed, "capmetro", new Date());

  assert.ok(typeof feedTimestamp === "number" && feedTimestamp > 0, "feed has a timestamp");
  assert.ok(rows.length > 100, `expected many vehicles, got ${rows.length}`);

  // Every row is tagged and carries the snapshot timestamp.
  for (const r of rows) {
    assert.equal(r.agency, "capmetro");
    assert.equal(r.feedTimestamp, feedTimestamp);
    assert.ok(r.entityId.length > 0);
  }

  // At least some rows have real coordinates and a matched trip.
  assert.ok(
    rows.some((r) => r.latitude !== null && r.longitude !== null),
    "some have position",
  );
  assert.ok(
    rows.some((r) => r.tripId !== null),
    "some are on a trip",
  );
});

test("a feed with no timestamp yields no rows (can't time or dedupe it)", () => {
  const fake = { header: {}, entity: [] } as unknown as FeedMessage;
  const { feedTimestamp, rows } = extractObservations(fake, "capmetro", new Date());
  assert.equal(feedTimestamp, null);
  assert.equal(rows.length, 0);
});

test("entities without a vehicle position are skipped", () => {
  const fake = {
    header: { timestamp: 1000 },
    entity: [
      { id: "alert-1" }, // no vehicle → skipped
      { id: "veh-1", vehicle: { position: { latitude: 30.1, longitude: -97.7 } } },
    ],
  } as unknown as FeedMessage;
  const { feedTimestamp, rows } = extractObservations(fake, "capmetro", new Date());
  assert.equal(feedTimestamp, 1000);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.entityId, "veh-1");
  assert.equal(rows[0]?.latitude, 30.1);
});

test("current_status 0 (INCOMING_AT) and sequence 0 are preserved, not treated as null", () => {
  const fake = {
    header: { timestamp: 2000 },
    entity: [{ id: "v", vehicle: { currentStatus: 0, currentStopSequence: 0 } }],
  } as unknown as FeedMessage;
  const { rows } = extractObservations(fake, "capmetro", new Date());
  assert.equal(rows[0]?.currentStatus, 0);
  assert.equal(rows[0]?.currentStopSequence, 0);
});
