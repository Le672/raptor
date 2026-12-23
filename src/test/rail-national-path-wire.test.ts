import { describe, expect, it } from "vitest";
import { nationalTrainsAt, parseNationalTimetable } from "../lib/rail-national";

const packed = [[1130000.123,230000.456],[1130001.001,229999.999],[1130000.999,230000.000]];
// Independent known vector, first longitude zigzag exceeds signed 32-bit.
const encoded = "E7:unvhjbAosbuuL{u@p[BA";
function timetable(paths: unknown[], ids: number[] = paths.map((_, i) => i)) {
  return parseNationalTimetable({
    schema: 1, feedDate: "2026-12-23",
    feedUrl: "https://github.com/wensimehrp/chinese-railway-gtfs/releases/tag/gtfs-20261223-120000",
    days: [["2026-12-23", ids.length, ids.length]],
    stations: [["AAA", "始发", 113, 23], ["BBB", "终到", 113.0001, 23]],
    trains: ids.map((id, i) => ["G"+ (100+i), 1, [[0,3600,3600],[1,7200,7200]], [id]]),
    paths
  });
}
const time = Date.parse("2026-12-23T01:30:00+08:00");

describe("national path wire compatibility", () => {
  it("preserves exact old coordinates with E7, including a negative delta and longitude over 107 degrees", () => {
    const [legacy, compact] = nationalTrainsAt(timetable([packed, encoded]), time);
    expect(compact.path).toEqual(legacy.path);
    expect(compact.point).toEqual(legacy.point);
    expect(compact.path?.length).toBe(3);
  });
  it("resolves direct and reversed references to array and E7 canonical rows without polluting cache", () => {
    const snapshot = timetable([packed, encoded, "P:0","R:0","P:1","R:1"], [3,5,2,4,0,1,3,0]);
    const result = nationalTrainsAt(snapshot,time);
    const forward = packed.map(([x,y]) => [x/10000,y/10000]);
    const backwards = [...forward].reverse();
    expect(result.map(t => t.path)).toEqual([backwards,backwards,forward,forward,forward,forward,backwards,forward]);
    expect(nationalTrainsAt(snapshot,time).map(t => t.path)).toEqual(result.map(t=>t.path));
    expect(snapshot.paths[0]).toEqual(packed);
  });
  it("rejects self, forward, nested, malformed and out-of-range reference ids", () => {
    const snapshot = timetable([encoded, "P:1","R:9","P:0","R:3","P:-1","P:01","P:0.1","P:9007199254740993","R:","P: 0", "P:0\n"], [1,2,4,5,6,7,8,9,10,11,-1,999,0.5]);
    expect(nationalTrainsAt(snapshot,time).every(t=>t.path===null && t.point===null)).toBe(true);
  });
  it("rejects malformed E7 and legacy rows without inventing train positions", () => {
    const invalid = ["E7:", "E7:~", encoded.slice(0,-1), "E7:☃", "E7:????????", "E7:~~~~~~~~?", "E7:"+"?".repeat(1_000_001), "E7:"+encoded.slice(3,15), [[NaN,230000],[1130000,230000]], [[1130000,230000],null], [[1130000,230000]], [[1130000,230000],[1130000,230000]], [[2000000,230000],[2010000,230000]], "unknown"];
    expect(nationalTrainsAt(timetable(invalid), time).every(t=>t.path===null && t.point===null)).toBe(true);
  });
});
