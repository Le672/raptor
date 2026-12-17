import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CityTransferRoute } from "../components/CityTransferRoute";

vi.mock("../lib/urban-rail", async importOriginal => {
  const original = await importOriginal<typeof import("../lib/urban-rail")>();
  return { ...original, loadUrbanRail: async () => new original.UrbanRailPlanner({
    schema: 1, updatedAt: "", sourceDate: "", source: "OpenStreetMap", stops: [], lines: [], anchors: [], excluded: 0,
  }) };
});
vi.mock("../lib/city-transit", async importOriginal => ({ ...await importOriginal<typeof import("../lib/city-transit")>(), cityCoordinateSources: async () => ({ anchors: [], coordinates: {} }) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it("shows the verified bus line automatically on a Huizhou interchange with no metro", async () => {
  const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
  const resolved = vi.fn();
  render(<CityTransferRoute link={{
    kind: "city", minimum: 90, note: "",
    from: { name: "惠州北", code: "HUA", city: "惠州", pinyin: "" },
    to: { name: "惠州南", code: "KNA", city: "惠州", pinyin: "" },
  }} availableMinutes={90} onResolved={resolved}/>);
  expect(await screen.findByText("54路")).toBeTruthy();
  expect(screen.getByText(/中途站未列/)).toBeTruthy();
  expect(screen.getByText(/时间不足/)).toBeTruthy();
  expect(screen.getByText("查看线路发布资料")).toBeTruthy();
  expect(fetchMock).not.toHaveBeenCalled();
  expect(resolved).toHaveBeenCalledWith(expect.objectContaining({ fare: null, operationVerified: false }));
});
