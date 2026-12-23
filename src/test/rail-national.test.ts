import mapVersion from "../data/rail-map-version.json";
import { describe, expect, it, vi } from "vitest";
import { nationalTrainsAt } from "../lib/rail-national";
import type { NationalTimetable } from "../lib/rail-national";
import { canonicalPageUrl } from "../../speed/src/site-routing.mjs";
import { railFeatureFromLocation } from "../lib/rail-navigation";
import { movingTrainBody, platformTrainBody } from "../lib/rail-national-detail";
import { distanceKm } from "../lib/train-position";
import { parseOfficialEquipment } from "../lib/rail-equipment";
import { clipRegionalTracks, containsBounds } from "../lib/rail-national-tracks";

const data: NationalTimetable = {
  schema: 1, feedDate: "2026-11-26",
  feedUrl: "https://github.com/wensimehrp/chinese-railway-gtfs/releases/tag/gtfs-20261126-120000",
  days: [["2026-11-26", 1, 1], ["2026-11-27", 1, null]],
  stations: [["AAA", "始发", 110, 30], ["BBB", "中间", 112, 30], ["CCC", "终到", 113, 30]],
  trains: [
    ["K123", 1, [[0, 23 * 3600, 23 * 3600], [1, 25 * 3600, 25 * 3600 + 600], [2, 26 * 3600, 26 * 3600]], [0, -1]],
    ["G101", 2, [[1, 3600, 3600], [2, 7200, 7200]], []],
  ],
  paths: [[[1100000, 300000], [1110000, 310000], [1120000, 300000]]],
};

const at = (clock: string) => Date.parse("2026-11-27T" + clock + "+08:00");

describe("nationwide timetable positions", () => {
  it("keeps the map on its direct railway subdomain route", () => {
    expect(canonicalPageUrl("https://www.yukino.bond/national")).toBe("https://cr.yukino.bond/national");
    expect(railFeatureFromLocation({ pathname: "/national", search: "" })).toBe("national");
  });

  it("keeps the actual origin date across midnight and follows the path when present", () => {
    const [train] = nationalTrainsAt(data, at("00:00:00"));
    expect(train).toMatchObject({ code: "K123", date: "2026-11-26", previous: "始发", next: "中间", nextAt: at("01:00:00") });
    expect(train.point?.[1]).toBeCloseTo(31, 1);
  });

  it("distinguishes intermediate dwell, departure and finished services", () => {
    const [overnight, morning] = nationalTrainsAt(data, at("01:05:00"));
    expect(overnight).toMatchObject({ stopped: true, point: [112, 30], previous: "中间", next: "终到" });
    expect(morning).toMatchObject({ code: "G101", stopped: false, path: null, point: null, previous: "中间", next: "终到" });
    expect(nationalTrainsAt(data, at("01:10:00"))[0]).toMatchObject({ stopped: false, previous: "中间", path: null, point: null });
    expect(nationalTrainsAt(data, at("02:00:00"))).toEqual([]);
  });

  it("does not reuse an expired calendar on a later date", () => {
    expect(nationalTrainsAt(data, Date.parse("2026-11-28T00:00:00+08:00"))).toEqual([]);
  });

  it("keeps the physical size of an official consist on the map", () => {
    const car = { httpCode: 200, status: 0, content: { status: 0, data: { trainStyle: "CR400BF-A",
      carInfo: [{ pictureName: "列车长度", pictureValue: "414.26m" }, { pictureName: "列车编组", pictureValue: "16辆" }] } } };
    expect(parseOfficialEquipment(car, null, "2026-11-27", at("01:00:00"))).toMatchObject({ lengthMeters: 414.26, coachCount: 16 });
    const [train] = nationalTrainsAt(data, at("00:15:00"));
    const body = movingTrainBody(train, 414.26)!;
    expect(Math.abs(distanceKm(body[0], body[1]) * 1000 - 414.26)).toBeLessThan(1);
  });

  it("distinguishes a matching mapped track from a platform-only length glyph", () => {
    const platforms: import("../lib/rail-national-detail").PlatformFeature[] = [
      [1, "edge", "8", "", ["8"], [[110, 30], [110.006, 30]]],
    ];
    const shape = platformTrainBody({ platforms, tracks: [] }, "08站台", 209)!;
    expect(shape).toMatchObject({ track: false, platformId: 1 });
    expect(distanceKm(shape.line[0], shape.line[1]) * 1000).toBeCloseTo(209, 1);
    const aligned = platformTrainBody({ platforms, tracks: [[2, ["8"], [[110, 30.0001], [110.006, 30.0001]]]] }, "8", 209)!;
    expect(aligned.track).toBe(true);
    expect(aligned.line[0][1]).toBeCloseTo(30.0001, 5);
    expect(platformTrainBody({ platforms, tracks: [] }, "9", 209)).toBeNull();
  });

  it("keeps tracks crossing a regional viewport and omits off-screen sections", () => {
    const result = clipRegionalTracks([
      [[109, 30], [111, 30]],
      [[109, 31], [111, 31]],
      [[108, 30], [109, 30], [110, 30], [110.05, 30], [111, 30], [112, 30]],
    ], [109.95, 29.95, 110.1, 30.1]);
    expect(Array.from(result.ends)).toEqual([4, 12]);
    expect(result.points[0]).toBeCloseTo(30, 2);
    expect(containsBounds([109.95, 29.95, 110.1, 30.1], [110, 30, 110.07, 30.07])).toBe(true);
    expect(containsBounds([109.95, 29.95, 110.1, 30.1], [109.94, 30, 110.07, 30.07])).toBe(false);
  });

  it("carries track classifications through clipping without inferring missing speeds", () => {
    const result = clipRegionalTracks([
      [[109, 30], [111, 30]],
      [[109, 31], [111, 31]],
      [[109, 30.03], [111, 30.03]],
      [[109, 30.04], [111, 30.04]],
    ], [109.95, 29.95, 110.1, 30.1], [2, 1, 1]);
    expect(Array.from(result.types)).toEqual([2, 1, 0]);
    const filtered = clipRegionalTracks([[[109, 30], [111, 30]], [[109, 30.01], [111, 30.01]]],
      [109.95, 29.95, 110.1, 30.1], [15, 0]);
    expect(Array.from(filtered.types)).toEqual([0]);
  });

  it("matches each viewport line to its class in the same versioned graph", async () => {
    const version = mapVersion.version;
    const file = `${version}/geometry-fixture.json`;
    const payload = JSON.stringify({ schema: 1, version, first: 0,
      lines: [[[110, 30], [110.02, 30]], [[110, 30.01], [110.02, 30.01]], [[110, 30.02], [110.02, 30.02]]] });
    const fetchMock = vi.fn(async (url: string) => {
      if (url === `/rail-network/${file}`) return new Response(payload);
      if (url === `/rail-network/${version}/${(mapVersion as { lineSpeedFolder?: string }).lineSpeedFolder ?? "national-source-speed-v2"}/index.json`) return Response.json({
        version, tiles: [], trackTypes: "80f", basis: "whole-line-source-speed-v2",
        geometry: [{ file, first: 0, count: 3, bytes: new TextEncoder().encode(payload).length,
          sha256: "", bounds: [109, 29, 111, 31] }],
      });
      throw new Error(`Unexpected URL ${url}`);
    });
    vi.resetModules();
    vi.stubGlobal("crypto", {});
    vi.stubGlobal("fetch", fetchMock);
    try {
      const { regionalTracks, preloadRegionalTracks } = await import("../lib/rail-national-tracks");
      await preloadRegionalTracks([109.9, 29.9, 110.1, 30.1]);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      const result = await regionalTracks([109.9, 29.9, 110.1, 30.1]);
      expect(Array.from(result.types)).toEqual([8, 0]);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("requests the track index and detail files by absolute URL in an object-URL worker", async () => {
    const origin = "https://cr.yukino.bond";
    const file = `${mapVersion.version}/map-fixture.json`;
    const tile = JSON.stringify({ schema: 1, version: mapVersion.version, lines: [[[110, 30], [110.02, 30]]] });
    const fetchMock = vi.fn(async (url: string) => {
      if (url === `${origin}/rail-network/${file}`) return new Response(tile);
      if (url === `${origin}/rail-network/${mapVersion.version}/national-overview-v1/index.json`) return Response.json({
        version: mapVersion.version, tiles: [],
        detail: [{ file, bytes: new TextEncoder().encode(tile).length, sha256: "", bounds: [109, 29, 111, 31] }],
      });
      throw new Error(`Unexpected URL ${url}`);
    });
    vi.resetModules();
    vi.stubGlobal("window", undefined);
    vi.stubGlobal("location", { origin, href: `blob:${origin}/fixture` });
    vi.stubGlobal("crypto", {});
    vi.stubGlobal("fetch", fetchMock);
    try {
      const { regionalTracks } = await import("../lib/rail-national-tracks");
      const result = await regionalTracks([109.9, 29.9, 110.1, 30.1]);
      expect(result.ends).toHaveLength(1);
      expect(result.classified).toBe(false);
      expect(Array.from(result.types)).toEqual([0]);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("audited inferred corridor", () => {
  it("positions D7596 at 09:25 UTC and keeps its unsupported adjacent leg off the map", () => {
    const d7596: NationalTimetable = {
      ...data, days: [["2026-12-18", 1, 1]],
      stations: [["IOQ", "深圳北", 114.024, 22.612], ["DNA", "东莞南", 114.06354, 22.84806],
        ["DAQ", "常平", 114.00038, 22.98718], ["RTQ", "东莞", 113.85442, 23.09123]],
      trains: [["D7596", 1, [[0,60840,61200],[1,62280,62340],[2,63060,63180],[3,63780,63900]],
        [-1,0,-1], "6i000D75960A"]],
      paths: [[[1140637.144,228480.613], [1140788.269,228645.166], [1140004.763,229869.543]]],
      pathProvenance: { "0": { source: "osm-inferred", networkVersion: "20261004-v1", corridor: "莞塘广联络线／广深ⅠⅡ线" } },
    };
    const result = (time: string) => nationalTrainsAt(d7596, Date.parse(`2026-12-18T${time}Z`))[0];
    expect(result("09:10:00")).toMatchObject({ code: "D7596", point: null, pathInferred: false });
    const moving = result("09:25:00");
    expect(moving).toMatchObject({ code: "D7596", previous: "东莞南", next: "常平",
      stopped: false, progress: .5, pathInferred: true });
    expect(moving.path?.[0][0]).toBeCloseTo(114.0637144, 7);
    expect(moving.point).not.toBeNull();
    expect(result("09:31:00")).toMatchObject({ stopped: true, previous: "常平", pathInferred: false });
  });
});

it("national train list carries complete timed station sequence only for audited same-day alias",async()=>{
 const {default:aliasData}=await import("../data/rail-bureau-service-aliases.json");
 const a=aliasData.rows.find(row=>row.date==="2026-12-21"&&row.code==="V6517")!;
 const stops=a.route.map((row,i)=>[i,Number(row[2]),Number(row[3])] as [number,number,number]);
 const feed:NationalTimetable={schema:1,feedDate:a.date,feedUrl:data.feedUrl,days:[[a.date,2,null]],stations:a.route.map(row=>[String(row[0]),String(row[1]),110,30]),trains:[[a.code,1,stops,[],a.trainNo],[a.donors[0].code,1,stops,[],a.trainNo]],paths:[]};
 const trains=nationalTrainsAt(feed,Date.parse(a.date+"T00:00:00+08:00")+(stops[0][2]+60)*1000);
 expect(trains.find(train=>train.code===a.code)?.bureauRoute).toEqual(a.route);
 expect(trains.find(train=>train.code===a.donors[0].code)?.bureauRoute).toBeUndefined();
});
