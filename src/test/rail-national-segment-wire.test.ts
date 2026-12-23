import { describe, expect, it } from "vitest";
import { nationalTrainsAt, parseNationalTimetable } from "../lib/rail-national";

const packed = [[1130000.123,230000.456],[1130001.001,229999.999],[1130000.999,230000.000]];
const segments = ["E7:unvhjbAosbuuL{u@p[","E7:mexhjbA_wauuLC@"];
const time = Date.parse("2026-12-23T01:30:00+08:00");
function timetable(paths: unknown[], pathSegments?: unknown, ids: number[] = paths.map((_, i) => i)) {
  return parseNationalTimetable({
    schema: 1, feedDate: "2026-12-23",
    feedUrl: "https://github.com/wensimehrp/chinese-railway-gtfs/releases/tag/gtfs-20261223-120000",
    days: [["2026-12-23",ids.length,ids.length]],
    stations: [["AAA","始发",113,23],["BBB","终到",113.0001,23]],
    trains: ids.map((id,i)=>["G"+(100+i),1,[[0,3600,3600],[1,7200,7200]],[id]]),
    paths, pathSegments
  });
}
describe("lossless segment dictionary wire", () => {
  it("joins oriented segments exactly, deduplicates only the shared seam, and reads P/R aliases of S", () => {
    const snapshot=timetable([packed,"S:?B","S:A@","P:1","R:1","R:0","E7:unvhjbAosbuuL{u@p[BA"],segments,[4,2,3,1,0,5,6,4,1]);
    const trains=nationalTrainsAt(snapshot,time);
    const forward=packed.map(([x,y])=>[x/10000,y/10000]), reverse=[...forward].reverse();
    expect(trains.map(t=>t.path)).toEqual([reverse,reverse,forward,forward,forward,reverse,forward,reverse,forward]);
    expect(trains[2].point).toEqual(trains[3].point);
    expect(nationalTrainsAt(snapshot,time).map(t=>t.path)).toEqual(trains.map(t=>t.path));
    expect(snapshot.pathSegments).toEqual(segments);
  });
  it("matches the independent producer wire fixture", () => {
    const fixture = ["E7:unvhjbAosbuuL{u@p[","E7:qexhjbA}vauuLBA"];
    const [forward,reverse] = nationalTrainsAt(timetable(["S:?A","S:B@"],fixture),time);
    const points=packed.map(([x,y])=>[x/10000,y/10000]);
    expect(forward.path).toEqual(points);
    expect(reverse.path).toEqual([...points].reverse());
  });
  it("rejects discontinuous seams, missing/out-of-range refs, nested/cyclic rows and broken varints", () => {
    const invalidDict=[...segments,"E7:unvhjbAosbuuLi{_|@olaE","S:?","P:0","E7:unvhjbAosbuuL"];
    const paths=["S:","S:?~","S:?C","S:?A","S:?G","S:E","S:I","S:K","S:☃","S:_?","S:~~~~~~~~?","S:"+"?".repeat(1000000),"P:12","P:12","R:14","S:?","P:13"];
    const invalid=[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,16];
    expect(nationalTrainsAt(timetable(paths,invalidDict,invalid),time).every(t=>t.point===null && t.path===null)).toBe(true);
    expect(nationalTrainsAt(timetable(["S:?"],undefined),time)[0].path).toBeNull();
  });
  it("caps the dictionary and assembled point count before allocating an unbounded path", () => {
    const tooManySegments = Array(250001).fill(segments[0]);
    expect(nationalTrainsAt(timetable(["S:?"],tooManySegments),time)[0].path).toBeNull();
    // Alternating forward and reverse of one segment has exact seams; the
    // assembled path would have 200001 points and must be rejected.
    expect(nationalTrainsAt(timetable(["S:"+"?@".repeat(100000)],segments),time)[0].path).toBeNull();
  });
  it("bounds the measured path memo to 8192 rows, keeps recent hits, and recomputes exact evictions", () => {
    const rows=Array.from({length:8193},()=>packed);
    const snapshot=timetable(rows,undefined,[0]);
    const before=nationalTrainsAt(snapshot,time)[0].path;
    expect(nationalTrainsAt(snapshot,time)[0].path).toBe(before);
    snapshot.trains=timetable(rows,undefined,Array.from({length:8192},(_,i)=>i+1)).trains;
    const recent=nationalTrainsAt(snapshot,time).at(-1)!.path;
    snapshot.trains=timetable(rows,undefined,[8192]).trains;
    expect(nationalTrainsAt(snapshot,time)[0].path).toBe(recent);
    snapshot.trains=timetable(rows,undefined,[0]).trains;
    const after=nationalTrainsAt(snapshot,time)[0].path;
    expect(after).toEqual(before);
    expect(after).not.toBe(before);
  });
  it("evicts old measured paths at the two-million-point budget even when canonical aliases share geometry", () => {
    const large=Array.from({length:200000},(_,i)=>packed[i%2]);
    const rows=[packed,large,...Array(10).fill("P:1")];
    const snapshot=timetable(rows,undefined,[0]);
    const before=nationalTrainsAt(snapshot,time)[0].path;
    snapshot.trains=timetable(rows,undefined,Array.from({length:11},(_,i)=>i+1)).trains;
    expect(nationalTrainsAt(snapshot,time).every(t=>t.path?.length===200000)).toBe(true);
    snapshot.trains=timetable(rows,undefined,[0]).trains;
    const after=nationalTrainsAt(snapshot,time)[0].path;
    expect(after).toEqual(before);
    expect(after).not.toBe(before);
  });
  it("lazily decodes only referenced segments: invalid unrelated entries never break valid legacy or S rows", () => {
    const badDictionary=new Proxy([...segments, "E7:☃", "S:?","R:0",null], {
      get(target,key,receiver) {
        if (typeof key === "string" && /^[2-9]$/.test(key)) throw Error("unreferenced segment read");
        return Reflect.get(target,key,receiver);
      }
    });
    const result=nationalTrainsAt(timetable([packed,"S:?B"],badDictionary),time);
    expect(result[0].path).toEqual(result[1].path);
    expect(result[0].point).toEqual(result[1].point);
  });
});
