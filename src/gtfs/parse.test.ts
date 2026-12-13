import { test } from "node:test";
import assert from "node:assert/strict";
import { gtfsTimeToSeconds, gtfsDateToISO, optText, optInt, optFloat, reqText } from "./parse.js";

test("gtfsTimeToSeconds: normal time", () => {
  assert.equal(gtfsTimeToSeconds("08:30:00"), 8 * 3600 + 30 * 60);
  assert.equal(gtfsTimeToSeconds("00:00:00"), 0);
});

test("gtfsTimeToSeconds: times past 24:00 (the after-midnight trap)", () => {
  assert.equal(gtfsTimeToSeconds("24:00:00"), 86400);
  assert.equal(gtfsTimeToSeconds("25:10:00"), 25 * 3600 + 10 * 60);
  // A single-digit hour is valid GTFS ("8:05:00").
  assert.equal(gtfsTimeToSeconds("8:05:00"), 8 * 3600 + 5 * 60);
});

test("gtfsTimeToSeconds: empty/absent becomes null", () => {
  assert.equal(gtfsTimeToSeconds(""), null);
  assert.equal(gtfsTimeToSeconds("   "), null);
  assert.equal(gtfsTimeToSeconds(undefined), null);
});

test("gtfsTimeToSeconds: malformed throws", () => {
  assert.throws(() => gtfsTimeToSeconds("8:5:0"));
  assert.throws(() => gtfsTimeToSeconds("08:60:00"));
  assert.throws(() => gtfsTimeToSeconds("abc"));
});

test("gtfsDateToISO: converts YYYYMMDD", () => {
  assert.equal(gtfsDateToISO("20261110"), "2026-11-10");
});

test("gtfsDateToISO: malformed throws", () => {
  assert.throws(() => gtfsDateToISO("2026-11-10"));
  assert.throws(() => gtfsDateToISO("261110"));
});

test("optText: trims and nullifies empties", () => {
  assert.equal(optText("  hi "), "hi");
  assert.equal(optText(""), null);
  assert.equal(optText(undefined), null);
});

test("reqText: throws when missing", () => {
  assert.equal(reqText("x", "field"), "x");
  assert.throws(() => reqText("", "field"));
});

test("optInt / optFloat: parse and validate", () => {
  assert.equal(optInt("3"), 3);
  assert.equal(optInt(""), null);
  assert.throws(() => optInt("3.5"));
  assert.equal(optFloat("30.283"), 30.283);
  assert.equal(optFloat(""), null);
  assert.throws(() => optFloat("not-a-number"));
});
