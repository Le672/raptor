import { test } from "node:test";
import assert from "node:assert/strict";
import { chooseSnapshot } from "./lib/f1-snapshot-refresh.mjs";
const response = { year: 2026, fetchedAt: "2026-04-08T19:10:00Z", errors: [], races: [{ round: "1" }], drivers: [{ Driver: {} }], teams: [{}] };
test("new fetch time alone does not change the deployed fallback", () => {
  assert.equal(chooseSnapshot("season", response, { ...response, fetchedAt: "2026-04-09T19:10:00Z" }), response);
});
test("do not replace valid content with partial source errors or an older race", () => {
  assert.equal(chooseSnapshot("season", response, { ...response, races: [], errors: ["bad"] }), response);
  const latest = { kind: "results", fetchedAt: response.fetchedAt, race: { date: "2026-04-09" }, results: [{}] };
  assert.equal(chooseSnapshot("results", latest, { ...latest, race: { date: "2026-04-08" } }), latest);
});
test("publish a genuinely changed validated calendar", () => {
  const fresh = { ...response, races: [...response.races, { round: "2" }] };
  assert.equal(chooseSnapshot("season", response, fresh), fresh);
});
