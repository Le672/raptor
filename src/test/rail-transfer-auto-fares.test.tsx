import { useAuthStore } from "../hooks/useAuthStore";
import { fixtureUser } from "./rail-auth-fixture";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { RailTransfer } from "../components/RailTransfer";
import { loadUrbanRail } from "../lib/urban-rail";
import { searchTransfers } from "../lib/rail-transfer";
import type { TransferResult } from "../lib/rail-transfer";
vi.mock("../lib/rail-transfer", async original => ({ ...await original<typeof import("../lib/rail-transfer")>(), searchTransfers: vi.fn() }));
const stations = [{ name: "北京南", code: "VNP", city: "北京", pinyin: "beijingnan" }, { name: "北京西", code: "BXP", city: "北京", pinyin: "beijingxi" }];
beforeEach(() => { useAuthStore.setState({ user: fixtureUser, token: null, isLoading: false }); vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-09T08:00:00+08:00")); });
afterEach(() => { cleanup(); useAuthStore.getState().logout(); localStorage.clear(); vi.useRealTimers(); vi.unstubAllGlobals(); });
async function setup(directPrice?: number, tripCount = 1) {
  const planner = await loadUrbanRail(), route = planner.route(stations[0], stations[1])!;
  const departureAt = Date.parse("2026-12-10T10:00:00+08:00");
  const direct = { code: "G999", date: "2026-12-10", fromCode: "VNP", toCode: "BXP", from: "北京南", to: "北京西", departure: "10:00", arrival: "11:00", duration: "01:00", saleStatus: "Y", trainsetModel: null, departureAt, arrivalAt: departureAt + 3600000, seats: [{ label: "二等座", value: "有", price: directPrice, available: true }] };
  const value: TransferResult = { date: "2026-12-10", from: "北京南", to: "北京西", checkedAt: new Date().toISOString(), trips: Array.from({ length: tripCount }, (_, index) => ({ id: `beijing-urban-${index}`, legs: [], connections: [], urbanOnly: route, departureAt, arrivalAt: departureAt + route.minutes * 60000, duration: route.minutes })), directTrains: directPrice == null ? [] : [direct], hubs: [], warnings: [], queryCount: 0, candidateCount: 0, hubLimit: 64, urban: { lines: 1, stops: 2, sourceDate: "2026-12-09" } };
  vi.mocked(searchTransfers).mockResolvedValue(value);
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (_input, init) => {
    const body = JSON.parse(String(init?.body));
    expect(body.city).toBe("北京");
    return Response.json({ quote: { routeId: body.route.id, routeDate: body.date, amount: 4, currency: "CNY", source: "北京地铁官方票价查询", checkedAt: "2026-12-09T00:00:00Z" } });
  }));
  localStorage.setItem("yukino-rail-transfer-v1", JSON.stringify({ from: "北京南", to: "北京西", date: "2026-12-10", allowUrban: true }));
  const view = render(<RailTransfer stations={stations} onPosition={vi.fn()}/>);
  await waitFor(() => expect(screen.getByRole("button", { name: "查询中转" })).toBeEnabled());
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "查询中转" })); });
  return view;
}
it("automatically updates the visible trip total and price evidence", async () => {
  const view = await setup();
  await waitFor(() => expect(view.container.querySelector(".rail-trip-total strong")).toHaveTextContent("¥4"));
  expect(screen.getByText(/北京地铁官方票价查询/)).toBeInTheDocument();
});
it("explains that the newly quoted transfer exceeds the direct fare", async () => {
  const view = await setup(3);
  await screen.findByText(/同日有票直达最低 ¥3/);
  await screen.findByText(/已隐藏 1 个贵于有票直达的方案/);
  expect(view.container.querySelectorAll(".rail-trip")).toHaveLength(0);
  fireEvent.click(screen.getByRole("checkbox", { name: "隐藏贵于有票直达的方案" }));
  await waitFor(() => expect(view.container.querySelector(".rail-trip-total strong")).toHaveTextContent("¥4"));
});

it("explains a zero-result view when all 24 candidates cost more and allows viewing both pages", async () => {
  const view = await setup(3, 24);
  await screen.findByText(/已隐藏 24 个贵于有票直达的方案/);
  expect(screen.getByText(/找到 24 个候选方案/)).toBeVisible();
  expect(view.container.querySelectorAll(".rail-trip")).toHaveLength(0);
  fireEvent.click(screen.getByRole("checkbox", { name: "隐藏贵于有票直达的方案" }));
  expect(view.container.querySelectorAll(".rail-trip")).toHaveLength(20);
  fireEvent.click(screen.getByRole("button", { name: "下一页" }));
  expect(view.container.querySelectorAll(".rail-trip")).toHaveLength(4);
});
