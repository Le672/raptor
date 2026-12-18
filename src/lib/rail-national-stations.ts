import knownGrades from "../data/rail-station-grades.json";
import referenceGrades from "../data/rail-station-grade-references.json";
import type { NationalStation, NationalTimetable } from "./rail-national";

export const railwayGradeLabels = ["特等站", "一等站", "二等站", "三等站", "四等站", "五等站"] as const;
export type StationDisplay = "daily30" | "daily100" | "all" | "hidden" | "grade-unknown" | `grade-${number}`;
type LocatedGrade = { name: string; grade: number; source: string; reference: boolean };

// A bundled, citation-bearing snapshot, not a client lookup or a traffic estimate.
const grades = new Map<string, LocatedGrade>();
const conflicts = new Set<string>();
for (const [code, name, grade, source] of referenceGrades as [string, string, number, string][]) {
  if (!/^[A-Z]{3}$/.test(code) || !name || !Number.isInteger(grade) || !railwayGradeLabels[grade] ||
      !/^https:\/\/zh\.wikipedia\.org\/w\/index\.php\?oldid=\d+$/.test(source) || conflicts.has(code)) continue;
  const previous = grades.get(code);
  if (previous && (previous.grade !== grade || previous.name !== name)) {
    grades.delete(code); conflicts.add(code);
  } else grades.set(code, { name, grade, source, reference: true });
}
for (const [code, name, grade, source] of knownGrades) {
  if (typeof code === "string" && typeof name === "string" && typeof source === "string" &&
      typeof grade === "number" && Number.isInteger(grade) && railwayGradeLabels[grade]) {
    grades.set(code, { name, grade, source, reference: false });
  }
}

export function railwayStationGrade([code, name]: NationalStation) {
  const entry = grades.get(code);
  return entry?.name === name ? entry : undefined;
}

// Daily counts are scheduled train visits, not real passenger traffic and not station grades.
export function scheduledStationServiceCounts(data: NationalTimetable, date: string) {
  const counts = Array<number>(data.stations.length).fill(0);
  const today = Date.parse(date + "T00:00:00+08:00");
  const days = data.days.map(([day], index) => ({
    start: (today - Date.parse(day + "T00:00:00+08:00")) / 1000,
    flag: 1 << index,
  })).filter(({ start }) => start >= 0);
  for (const [, flags, stops] of data.trains) {
    const first = stops[0], last = stops.at(-1);
    if (!first || !last) continue;
    for (const { start, flag } of days) {
      const end = start + 86400;
      if (!(flag & flags) || first[1] >= end || last[2] < start) continue;
      const seen = new Set<number>();
      for (const [station, arrival, departure] of stops) {
        if (station < 0 || station >= counts.length || seen.has(station)) continue;
        if (arrival >= start && arrival < end || departure >= start && departure < end) {
          seen.add(station);
          counts[station]++;
        }
      }
    }
  }
  return counts;
}

export function stationDisplayModel(data: NationalTimetable, today: string) {
  const thresholds = scheduledStationServiceCounts(data, today);
  const byCode = new Map<string, NationalStation>();
  const byMode = new Map<StationDisplay, NationalStation[]>([
    ["all", data.stations], ["hidden", []], ["daily30", []], ["daily100", []], ["grade-unknown", []],
  ]);
  data.stations.forEach((station, index) => {
    byCode.set(station[0], station);
    if (thresholds[index] >= 30) byMode.get("daily30")!.push(station);
    if (thresholds[index] >= 100) byMode.get("daily100")!.push(station);
    const record = railwayStationGrade(station);
    if (!record) byMode.get("grade-unknown")!.push(station);
    else {
      const key = `grade-${record.grade}` as const;
      if (!byMode.has(key)) byMode.set(key, []);
      byMode.get(key)!.push(station);
    }
  });
  const unknownGradeCount = byMode.get("grade-unknown")!.length;
  return { byCode, byMode, unknownGradeCount, knownGradeCount: byCode.size - unknownGradeCount };
}
