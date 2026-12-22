import { test, expect } from "vitest";
import { categoryOf, nationalCategoryOptions, nationalTrainColor, nationalTrainsAt, trainPrefixOf, type NationalTimetable } from "../lib/rail-national";

test("uses the 12/28 Beijing departure date, not the observer date, to distinguish reused prefixes", () => {
  expect(categoryOf("T10", "2026-12-27")).toBe("classic");
  expect(categoryOf("K20", "2026-12-27")).toBe("classic");
  expect(categoryOf("C10", "2026-12-27")).toBe("intercity");
  expect(categoryOf("S10", "2026-12-27")).toBe("suburban");
  expect(categoryOf("Y10", "2026-12-27")).toBe("tourist");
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

test("lists each public prefix even without trains, and adds new letters found in the snapshot", () => {
  const base = ["X", "G", "T", "K", "D", "C", "S", "Z", "N", "V", "Y", "L", "A", "numeric", "other"];
  expect(nationalCategoryOptions("2026-12-18").map(({ id }) => id)).toEqual(base);
  const withOther = nationalCategoryOptions("2026-12-28", ["p120", "P121", "Ｒ１０", "G2", "6888"]);
  expect(withOther.map(({ id }) => id)).toEqual([...base.slice(0, -2), "P", "R", "numeric", "other"]);
  expect(withOther.find(x => x.id === "T")?.label).toBe("高速 T · 300");
  expect(withOther.find(x => x.id === "K")?.label).toBe("高速 K · 200–250");
  expect(categoryOf("X10", "2026-12-28")).toBe("high");
  expect(nationalCategoryOptions("2026-12-18").find(x => x.id === "T")?.label).toBe("特快 T");
});

test("one prefix never swallows a different prefix or a different number shape", () => {
  expect(["G10","x10"," t20","Ｋ１２","0001","待核"].map(trainPrefixOf))
    .toEqual(["G","X","T","K","numeric","other"]);
  expect(trainPrefixOf("G1/G2")).toBe("G");
  expect(trainPrefixOf("R100")).toBe("R");
});

test("uses new-rule palette in the upcoming filter while live services retain their departure-day color", () => {
  const newOptions = nationalCategoryOptions("2026-12-28");
  const legacyOptions = nationalCategoryOptions("2026-12-27");
  const color = (options: typeof newOptions, id: string) => options.find(row => row.id === id)?.color;
  expect(new Set([color(newOptions, "G"), color(newOptions, "T"), color(newOptions, "K"), color(newOptions, "D"), color(newOptions, "Z")]).size).toBe(5);
  expect(color(legacyOptions, "T")).toBe(color(legacyOptions, "Z"));
  expect(color(legacyOptions, "K")).toBe(color(legacyOptions, "Z"));
  for (const code of ["T", "K"]) {
    expect(nationalTrainColor(code + "10", "2026-12-27")).toBe(color(legacyOptions, code));
    expect(nationalTrainColor(code + "10", "2026-12-28")).toBe(color(newOptions, code));
  }
  // A known Hong Kong high-speed service keeps its explicit high-speed classification.
  expect(nationalTrainColor("T10", "2026-12-27", "high")).toBe(color(legacyOptions, "G"));
});