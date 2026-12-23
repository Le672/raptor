import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { beijingDay, nationalTrainsAt, parseNationalTimetable } from "../lib/rail-national";
import NationalRail from "../components/NationalRail";

vi.mock("../components/NationalRailMap", () => ({ NationalRailMap: () => null }));
vi.mock("../hooks/useNationalRailDetail", () => ({ equipmentKey: () => "", useNationalRailDetail: () => ({ equipment: {} }) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const now = Date.now(), date = beijingDay(now);
const sec = Math.floor((now - Date.parse(date + "T00:00:00+08:00")) / 1000);
const source = { source: "osm-inferred", networkVersion: "fixture", corridor: "双候选" };
const wire = {
  schema: 1, feedDate: date, feedUrl: "https://github.com/wensimehrp/chinese-railway-gtfs/releases/tag/gtfs-20261223-120000",
  days: [[date, 3, 3]], stations: [["AAA", "始发", 113, 23], ["BBB", "终到", 114, 24]],
  paths: [[[1130000,230000],[1140000,240000]], "P:0", "P:2"],
  pathProvenance: { "0": { ...source, confidence: "low" }, "1": source, "2": { ...source, confidence: "low" } },
  trains: [0,1,2].map(id => ["G"+(100+id), 1, [[0,sec-60,sec-60],[1,sec+3600,sec+3600]], [id]]),
};

it("assigns low confidence only to a valid current inferred path, without inheriting alias source metadata", () => {
  const trains = nationalTrainsAt(parseNationalTimetable(wire),now);
  expect(trains[0]).toMatchObject({pathInferred:true,pathLowConfidence:true});
  expect(trains[1]).toMatchObject({pathInferred:true,pathLowConfidence:false});
  expect(trains[2]).toMatchObject({pathInferred:false,pathLowConfidence:false,path:null,point:null});
});

it("warns on lower-confidence trains and preserves ordinary inferred and unknown path language", async () => {
  vi.stubGlobal("fetch",vi.fn(async(path:string) => Response.json(path === "/api/rail-bureaus" ? {source:"12306", rows:[]} : wire)));
  render(<NationalRail onPosition={()=>{}}/>);
  const side = within(await screen.findByRole("complementary",{name:"车次列表"}));
  const low = await side.findByRole("button",{name:/G100/});
  expect(low).toHaveTextContent("低置信");
  fireEvent.click(low);
  const detail = within(document.querySelector(".rail-national-detail") as HTMLElement);
  expect(detail.getByText("铁路网推算（低置信）· 非实时定位")).toBeVisible();
  fireEvent.click(side.getByRole("button",{name:/G101/}));
  expect(detail.getByText(/按时刻表及铁路网推定径路，非官方径路/)).toBeVisible();
  expect(detail.queryByText("铁路网推算（低置信）· 非实时定位")).toBeNull();
  fireEvent.click(side.getByRole("button",{name:/G102/}));
  expect(detail.getByText(/缺少本区间轨道路径/)).toBeVisible();
});
