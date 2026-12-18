import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import NationalRail from "../components/NationalRail";
import type { NationalStation, NationalTimetable, NationalTrain } from "../lib/rail-national";

vi.mock("../components/NationalRailMap", () => ({ NationalRailMap: ({ stations, trains }: {
  stations: NationalStation[]; trains: NationalTrain[];
}) => <><output data-testid="map-stations">{stations.map(([code]) => code).join(" ")}</output>
<output data-testid="map-trains">{trains.map(({ code }) => code).join(" ")}</output></> }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const date = "2026-12-18", yesterday = "2026-12-17", todaySecond = 43200;
const fixture: NationalTimetable = {
  schema: 1, feedDate: date,
  feedUrl: "https://github.com/wensimehrp/chinese-railway-gtfs/releases/tag/gtfs-20261218-010000",
  days: [[yesterday, 1, 1], [date, 31, 31]],
  stations: [["VNP", "北京南", 116.37, 39.87], ["CUW", "重庆北", 106.55, 29.60], ["AAA", "无记录", 112, 31],
    ["QJN", "不是潜江", 113, 32], ["KHN", "花湖", 115, 30]],
  paths: [],
  trains: [
    ...Array.from({ length: 30 }, (_, i): NationalTimetable["trains"][number] => [
      `G${100 + i}`, 2, [[0, todaySecond - 120, todaySecond - 120], [4, todaySecond + 1800, todaySecond + 1800]], [],
    ]),
    ["V100", 1, [[2, 86300, 86300], [1, 90000, 90100], [1, 90200, 90200], [3, 173000, 173000]], []],
  ],
};

it("uses formal grades only for exact documented identities, not traffic or station names", async () => {
  const { railwayStationGrade, scheduledStationServiceCounts } = await import("../lib/rail-national-stations");
  expect(railwayStationGrade(fixture.stations[0])?.grade).toBe(0);
  expect(railwayStationGrade(fixture.stations[3])).toBeUndefined();
  expect(railwayStationGrade(["AAA", "北京南", 116, 39])).toBeUndefined();
  expect(scheduledStationServiceCounts(fixture, date)).toEqual([30, 1, 0, 0, 30]);
});

it("filters only map station markers; searched hidden stations still appear when manually located", async () => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse(date + "T12:00:00+08:00"));
  vi.stubGlobal("fetch", vi.fn(async (path: string) => Response.json(path === "/api/rail-bureaus"
    ? { source: "12306", rows: [] } : fixture)));
  render(<NationalRail onPosition={() => {}} />);
  const filter = await screen.findByRole("combobox", { name: "车站标记" });
  expect(await screen.findByText("G100", { selector: "strong" })).toBeVisible();
  expect(filter).toHaveValue("daily30");
  expect(screen.getByTestId("map-stations")).toHaveTextContent(/^VNP KHN$/);
  expect(screen.getByTestId("map-trains")).toHaveTextContent(/G100/);
  expect(screen.queryByRole("option", { name: /二等站|五等站/ })).not.toBeInTheDocument();
  fireEvent.change(filter, { target: { value: "grade-1" } });
  expect(screen.getByTestId("map-stations")).toHaveTextContent(/^CUW$/);
  fireEvent.change(filter, { target: { value: "hidden" } });
  expect(screen.getByTestId("map-stations")).toBeEmptyDOMElement();
  fireEvent.change(screen.getByRole("textbox", { name: "搜索车次或车站" }), { target: { value: "重庆北" } });
  fireEvent.click(screen.getByRole("button", { name: /^重庆北$/ }));
  expect(screen.getByTestId("map-stations")).toHaveTextContent(/^CUW$/);
  expect(screen.getByTestId("map-trains")).toHaveTextContent(/G100/);
  fireEvent.click(screen.getByRole("button", { name: "全国视图" }));
  expect(screen.getByTestId("map-stations")).toBeEmptyDOMElement();
});
