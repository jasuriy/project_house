// Run with `npm test` (Node's own test runner; Node strips the types from catalog.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { dayMonthYear } from "./catalog.ts";

test("dayMonthYear: day, three-letter month, year, in UTC", () => {
  assert.equal(dayMonthYear("2026-11-30T09:00:00Z"), "30 Nov 2026");
  assert.equal(dayMonthYear("2026-09-05T00:00:00Z"), "5 Sep 2026"); // never "Sept"
  assert.equal(dayMonthYear("2026-12-31T23:30:00Z"), "31 Dec 2026"); // UTC, not the local day
});
