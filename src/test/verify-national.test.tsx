import { test, expect, vi } from "vitest";
import { act, fireEvent, render, within } from "@testing-library/react";
import { OFFICIAL_BUREAU_ENDPOINT } from "../lib/rail-bureau";
import NationalRail from "../components/NationalRail";
import metroEmblem from "../assets/rail-operators/guangzhou-metro.svg";

vi.mock("../components/NationalRailMap", () => ({ NationalRailMap: () => null }));
vi.mock("../hooks/useNationalRailDetail", () => ({ useNationalRailDetail: () => ({ equipment: {} }) }));
const equipment = vi.hoisted(() => vi.fn());
vi.mock("../lib/rail-equipment", () => ({ getOfficialEquipment: equipment }));

test("loads confirmed bureau choices once without per-train requests", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-18T12:00:00+08:00"));
  const date = "2026-12-18", trainNo = "24000000G10A";
  const schedule = {
    schema: 1, days: [[date, 1, 1]], feedDate: date,
    feedUrl: "https://github.com/wensimehrp/chinese-railway-gtfs/releases/tag/gtfs-2026-12-18",
    stations: [["AAA", "北京南", 116, 40], ["BBB", "上海虹桥", 121, 31], ["XJA", "香港西九龙", 114, 22], ["IOQ", "深圳北", 114.03, 22.60]], paths: [],
    trains: [["G1", 1, [[0, 20000, 20000], [1, 60000, 60000]], [], trainNo],
      ["G5624", 1, [[2, 43000, 43000], [3, 45500, 45500]], [], "12000G562400"]],
  };
  const fetcher = vi.fn(async (url: string) => {
    if (url === "/api/rail-national") return Response.json(schedule);
    if (url === "/api/rail-bureaus") return Response.json({
      source: "12306", snapshot: { date, eligible: 1, confirmed: 1, references: [["G1", trainNo, "上海局"]] }, rows: [{date,queryDate:date,code:"G1",trainNo,bureau:"上海局",rawBureau:"上海",observedAt:Date.now()-1000,source:"12306",endpoint:OFFICIAL_BUREAU_ENDPOINT}],
    });
    throw new Error("Unexpected network request: " + url);
  });
  vi.stubGlobal("fetch", fetcher);
  const view = render(<NationalRail onPosition={vi.fn()} />);
  try {
    await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
    const notice = view.getByRole("note", { name: "铁路覆盖网使用说明" });
    expect(notice.textContent).toContain("非地理地图");
    expect(notice.textContent).toContain("不表示行政区划或国界");
    expect(notice.textContent).toContain("不可用于导航");
    expect(fetcher.mock.calls.map(([url]) => url).sort()).toEqual(["/api/rail-bureaus", "/api/rail-national"]);
    expect(equipment).not.toHaveBeenCalled();
    expect(view.getByText(/当前车次已确认当日担当 1 · 独立运营 1 \/ 2 趟/)).toBeTruthy();
    const types = within(view.getByRole("group", { name: "列车类别" }));
    expect(types.getAllByRole("button")).toHaveLength(16);
    for (const label of ["高速 G · 350", "高速 X · >350", "高速 T · 300", "高速 K · 200–250", "普速 Z · 160", "普速 N · 140", "普速 V · 120", "纯数字车次", "其他"]) {
      expect(types.getByRole("button", { name: label })).toBeTruthy();
    }
    expect(view.getByText(/12月28日起采用新配色/)).toBeTruthy();
    const dotColor = (label: string) => types.getByRole("button", { name: label }).querySelector("i")?.style.background;
    expect(dotColor("高速 T · 300")).not.toBe(dotColor("普速 Z · 160"));
    expect(dotColor("高速 K · 200–250")).not.toBe(dotColor("普速 Z · 160"));
    fireEvent.click(types.getByRole("button", { name: "高速 X · >350" }));
    expect(view.queryByText("G1")).toBeNull();
    fireEvent.click(types.getByRole("button", { name: "高速 G · 350" }));
    expect(view.getByText("G1")).toBeTruthy();
    fireEvent.click(types.getByRole("button", { name: "全部" }));

    const filters = within(view.getByRole("group", { name: "担当局／运营方" }));
    expect(filters.getAllByRole("button")).toHaveLength(23);
    const shanghai = filters.getByRole("button", { name: /上海局.*1/ });
    const harbin = filters.getByRole("button", { name: /哈尔滨局.*0/ });
    expect(filters.getByRole("button", { name: /广州地铁.*0/ }).querySelector("img")?.getAttribute("src")).toBe(metroEmblem);
    const marks = filters.getAllByRole("button")
      .map(button => button.querySelector("img")?.getAttribute("src"))
      .filter(Boolean);
    expect(marks).toHaveLength(20);
    expect(new Set(marks).size).toBe(20);
    expect(shanghai.querySelector("img")?.getAttribute("src")).toMatch(/shanghai/);
    expect(harbin.querySelector("img")?.getAttribute("src")).toMatch(/harbin/);
    const mtr = filters.getByRole("button", { name: /港铁.*1/ });
    expect(mtr.querySelector("img")?.getAttribute("src")).toMatch(/hong-kong-mtr/);
    fireEvent.click(mtr);
    expect(mtr.getAttribute("aria-pressed")).toBe("true");
    expect(view.getByText("G5624")).toBeTruthy();
    expect(view.queryByText("G1")).toBeNull();
    fireEvent.click(harbin);
    expect(harbin.getAttribute("aria-pressed")).toBe("true");
    expect(view.queryByText("G1")).toBeNull();
    fireEvent.click(shanghai);
    expect(shanghai.getAttribute("aria-pressed")).toBe("true");
    expect(view.getByText("G1")).toBeTruthy();
    expect(view.getByText("车次总览")).toBeTruthy();
    expect(view.getByText("当前区间")).toBeTruthy();
  } finally {
    view.unmount();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
