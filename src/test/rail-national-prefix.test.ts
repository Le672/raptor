import { test, expect } from "vitest";
import { categoryOf, nationalTrainsAt, type NationalTimetable } from "../lib/rail-national";

test("uses the 12/28 Beijing departure date, not the observer date, to distinguish reused prefixes", () => {
  expect(categoryOf("T10", "2026-12-27")).toBe("classic");
  expect(categoryOf("K20", "2026-12-27")).toBe("classic");
  expect(categoryOf("C10", "2026-12-27")).toBe("emu");
  for (const code of ["G10", "T10", "K20"]) expect(categoryOf(code, "2026-12-28")).toBe("high");
  expect(categoryOf("C10", "2026-12-28")).toBe("intercity");
  expect(categoryOf("S10", "2026-12-28")).toBe("suburban");
  expect(categoryOf("D10", "2026-12-28")).toBe("emu");
  expect(categoryOf("Y10", "2026-12-28")).toBe("tourist");
  for (const code of ["Z10", "N10", "V10", "0001"]) expect(categoryOf(code, "2026-12-28")).toBe("classic");
  const data: NationalTimetable = {
    schema: 1, feedDate: "2026-12-28", feedUrl: "", days: [["2026-12-27", 1, 1], ["2026-12-28", 1, 1]],
    stations: [["AAA", "始发", 110, 30], ["BBB", "终到", 111, 30]], paths: [],
    trains: [["K20", 1, [[0, 86000, 86000], [1, 91000, 91000]], []], ["K20", 2, [[0, 0, 0], [1, 4600, 4600]], []]],
  };
  expect(nationalTrainsAt(data, Date.parse("2026-12-28T00:01:00+08:00")).map(row => [row.date, row.category]))
    .toEqual([["2026-12-27", "classic"], ["2026-12-28", "high"]]);
});
