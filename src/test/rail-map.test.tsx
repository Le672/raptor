import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import L from "leaflet";
import { RailMap } from "../components/RailMap";
import { locateJourney, parseJourney, parseRailwayMap } from "../lib/train-position";
import { gcjToWgs84 } from "../lib/rail-gps";
import { k123, k123Map } from "./fixtures/conventional-position";
import * as networkLoader from "../lib/rail-network";
import * as trackLoader from "../lib/rail-national-tracks";
import type { RailwayNetworkManifest } from "../lib/rail-network";
describe("full map layer controls", () => {
  it("zooms at the wheel pointer on the map without trapping wheel events outside it", async () => {
    const mapFactory = vi.spyOn(L, "map");
    const view = render(<RailMap journey={null} route={null} position={null} fix={null} match={null} gpsEnabled={false} />);
    try {
      const instance = mapFactory.mock.results.at(-1)!.value as L.Map;
      const anchoredZoom = vi.spyOn(instance, "setZoomAround");
      const canvas = screen.getByRole("region");
      const initialZoom = instance.getZoom();
      expect(fireEvent.wheel(screen.getByRole("group", { name: "地图图层" }), { deltaY: -120, cancelable: true })).toBe(true);
      expect(fireEvent.wheel(canvas, { deltaY: -120, clientX: 130, clientY: 84, cancelable: true })).toBe(false);
      await waitFor(() => expect(instance.getZoom()).toBeGreaterThan(initialZoom));
      expect(anchoredZoom).toHaveBeenCalledWith(expect.objectContaining({ x: 130, y: 84 }), expect.any(Number));
    } finally { view.unmount(); mapFactory.mockRestore(); }
  });

  it("cancels Leaflet's pending wheel zoom when the map is immediately unmounted", async () => {
    const factory = vi.spyOn(L, "map");
    const view = render(<RailMap journey={null} route={null} position={null} fix={null} match={null} gpsEnabled={false} />);
    const instance = factory.mock.results.at(-1)!.value as L.Map;
    const anchoredZoom = vi.spyOn(instance, "setZoomAround").mockReturnValue(instance);
    try {
      fireEvent.wheel(screen.getByRole("region"), { deltaY: -120, cancelable: true });
      view.unmount();
      await new Promise(resolve => setTimeout(resolve, 80));
      expect(anchoredZoom).not.toHaveBeenCalled();
    } finally { view.unmount(); factory.mockRestore(); }
  });

  it("preserves manual zoom as live fixes and asynchronously enriched route data arrive", async () => {
    const original = { canvas: L.Browser.canvas, svg: L.Browser.svg };
    Object.assign(L.Browser, { canvas: false, svg: true });
    const now = Date.parse("2026-09-30T09:36:00+08:00");
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    const mapFactory = vi.spyOn(L, "map");
    const journey = parseJourney(k123, "K123", "2026-09-29", now);
    const stations = parseRailwayMap(k123Map, journey).stations.map(point => point ? gcjToWgs84(point) : null);
    const props = { journey, stations, route: null, position: locateJourney(journey, now), match: null, gpsEnabled: true };
    const fix = { latitude: 32.26, longitude: 111.59, accuracy: 20, speed: 20, heading: 270, timestamp: now };
    const view = render(<RailMap {...props} fix={null} />);
    try {
      const instance = mapFactory.mock.results.at(-1)!.value as L.Map;
      fireEvent.wheel(screen.getByRole("region"), { deltaY: -120, cancelable: true });
      const fit = vi.spyOn(instance, "fitBounds");
      const center = vi.spyOn(instance, "setView");
      const pan = vi.spyOn(instance, "panTo");
      view.rerender(<RailMap {...props} journey={{ ...journey }} stations={[...stations]} fix={fix} />);
      expect(fit).not.toHaveBeenCalled();
      expect(center).not.toHaveBeenCalled();
      expect(pan).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "当前位置" })).toHaveAttribute("aria-pressed", "false");
      fireEvent.click(screen.getByRole("button", { name: "当前位置" }));
      expect(screen.getByRole("button", { name: "当前位置" })).toHaveAttribute("aria-pressed", "true");
      fireEvent.wheel(screen.getByRole("region"), { deltaY: -120, cancelable: true });
      expect(screen.getByRole("button", { name: "当前位置" })).toHaveAttribute("aria-pressed", "false");
      await waitFor(() => expect(center).toHaveBeenCalled());
      fireEvent.click(screen.getByRole("button", { name: "全程" }));
      expect(fit).toHaveBeenCalledOnce();
    } finally { view.unmount(); mapFactory.mockRestore(); clock.mockRestore(); Object.assign(L.Browser, original); }
  });


  it("preserves the existing geographic-map railway overlay and its hide toggle", async () => {
    const original = { canvas: L.Browser.canvas, svg: L.Browser.svg };
    Object.assign(L.Browser, { canvas: false, svg: true });
    const cached = vi.spyOn(networkLoader, "loadRailNetworkOverview").mockResolvedValue({
      manifest: { schema: 1, version: "20261004-v1", snapshotAt: "2026-10-04T20:20:21Z" } as RailwayNetworkManifest,
      lines: [[[113, 23], [113.1, 23.1], [113.2, 23.15]]],
    });
    const factory = vi.spyOn(L, "polyline");
    const view = render(<RailMap journey={null} route={null} position={null} fix={null} match={null} gpsEnabled={false} />);
    try {
      fireEvent.click(screen.getByRole("button", { name: "2D 地图" }));
      await within(view.container.querySelector(".rail-map-legend") as HTMLElement).findByText("铁路网");
      // The cache label can render before Leaflet's scheduled drawing effect.
      await waitFor(() => expect(factory).toHaveBeenCalled());
      const line = factory.mock.results.at(-1)!.value as L.Polyline;
      expect(line.getLatLngs()).toHaveLength(1);
      expect((line.getLatLngs()[0] as L.LatLng[])).toHaveLength(3);
      expect(screen.getByRole("checkbox", { name: "铁路网" })).toBeChecked();
      fireEvent.click(screen.getByRole("checkbox", { name: "铁路网" }));
      expect(within(view.container.querySelector(".rail-map-legend") as HTMLElement).queryByText("铁路网")).toBeNull();
      expect(line.getElement()).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("checkbox", { name: "铁路网" }));
      fireEvent.click(screen.getByRole("button", { name: "卫星图" }));
      const satellite = factory.mock.results.at(-1)!.value as L.Polyline;
      expect((satellite.getLatLngs()[0] as L.LatLng[])[0]).toMatchObject({ lng: 113, lat: 23 });
    } finally { view.unmount(); cached.mockRestore(); factory.mockRestore(); Object.assign(L.Browser, original); }
  });
  it("uses the filtered shared raster and detailed geometry in railway-only mode, never the legacy overlay", async () => {
    const original = { canvas: L.Browser.canvas, svg: L.Browser.svg };
    Object.assign(L.Browser, { canvas: false, svg: true });
    const raster = vi.spyOn(trackLoader, "loadNationalRasterIndex").mockResolvedValue({
      root: "/rail-network/fixture/operating", version: "fixture", tiles: ["5-25-13"], classified: true,
    });
    const detail = vi.spyOn(trackLoader, "regionalTracks").mockResolvedValue({
      points: new Float64Array([30,110,30.01,110.01]), ends: new Uint32Array([4]), types: new Uint8Array([0]), classified: true,
    });
    const legacy = vi.spyOn(networkLoader, "loadRailNetworkOverview");
    const factory = vi.spyOn(L, "map");
    const view = render(<RailMap journey={null} route={null} position={null} fix={null} match={null} gpsEnabled={false} />);
    try {
      await screen.findByText("运营铁路网");
      expect(raster).toHaveBeenCalledWith(true);
      expect(legacy).not.toHaveBeenCalled();
      expect(detail).not.toHaveBeenCalled();
      act(() => factory.mock.results.at(-1)!.value.setZoom(12));
      await waitFor(() => expect(detail).toHaveBeenCalledWith(expect.any(Array), true));
      expect(legacy).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("checkbox", { name: "铁路网" }));
      expect(screen.queryByText("运营铁路网")).toBeNull();
    } finally { view.unmount(); raster.mockRestore(); detail.mockRestore(); legacy.mockRestore(); factory.mockRestore(); Object.assign(L.Browser, original); }
  });
  it("uses only the cached rail layer by default and optional maps on demand", () => {
    const tiles = vi.spyOn(L,"tileLayer");
    const view = render(<RailMap journey={null} route={null} position={null} fix={null} match={null} gpsEnabled={false} />);
    expect(screen.getByRole("button", { name: "铁路线路图" })).toHaveAttribute("aria-pressed", "true");
    expect(tiles).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "卫星图" }));
    expect(screen.getByRole("link", { name: "Sentinel-2 cloudless" })).toBeInTheDocument();
    expect(screen.getByText(/10 米分辨率/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "放大一级" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "2D 地图" }));
    expect(screen.getByRole("link", { name: "高德地图" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", {name:"铁路线路图"}));
    expect(tiles).toHaveBeenCalledTimes(2);
    tiles.mockRestore();
    view.unmount();
  });
  it("shows conventional stops and centers the first GPS fix without drawing an invented track", () => {
    // jsdom supports SVG elements but has no real canvas context.
    const original = { canvas: L.Browser.canvas, svg: L.Browser.svg };
    Object.assign(L.Browser, { canvas: false, svg: true });
    const now = Date.parse("2026-09-30T09:36:00+08:00");
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    const setView = vi.spyOn(L.Map.prototype, "setView");
    const polyline = vi.spyOn(L, "polyline");
    const circleMarker = vi.spyOn(L, "circleMarker");
    const journey = parseJourney(k123, "K123", "2026-09-29", now);
    const stations = parseRailwayMap(k123Map, journey).stations.map(point => point ? gcjToWgs84(point) : null);
    const props = { journey, stations, route: null, position: locateJourney(journey, now), match: null, gpsEnabled: true };
    const fix = { latitude: 32.26, longitude: 111.59, accuracy: 20, speed: 20, heading: 270, timestamp: now };
    try {
      const view = render(<RailMap {...props} fix={fix} />);
      expect(screen.getByText(/已显示 4 \/ 4 个停靠站/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "全程" })).toBeEnabled();
      expect(screen.getByRole("button", { name: "当前位置" })).toHaveAttribute("aria-pressed", "true");
      expect(setView).toHaveBeenCalledWith([32.257632050264384, 111.59570871340325], expect.any(Number), expect.objectContaining({ animate: false }));
      expect(polyline).not.toHaveBeenCalled();
      const tooltips = circleMarker.mock.results.map(result => (result.value as L.CircleMarker).getTooltip()?.getContent()).filter(Boolean) as HTMLElement[];
      expect(tooltips.some(element => element.textContent === "下一停靠站：十堰（时刻表）")).toBe(true);
      expect(tooltips.some(element => element.textContent?.includes("设备实时位置"))).toBe(true);
      expect(tooltips.some(element => element.textContent?.includes("K123") && element.textContent.includes("站间模拟位置"))).toBe(false);
      expect(screen.getByRole("button", { name: "列车位置" })).toBeDisabled();
      // Changing the basemap redraws the very same GPS fix, rather than moving the device or double-converting it.
      fireEvent.click(screen.getByRole("button", { name: "卫星图" }));
      const satelliteGps = circleMarker.mock.results.map(result => result.value as L.CircleMarker).filter(marker =>
        (marker.getTooltip()?.getContent() as HTMLElement)?.textContent?.includes("设备实时位置")).at(-1)!;
      expect(satelliteGps.getLatLng()).toMatchObject({ lat: 32.26, lng: 111.59 });
      fireEvent.click(screen.getByRole("button", { name: "2D 地图" }));
      const domesticGps = circleMarker.mock.results.map(result => result.value as L.CircleMarker).filter(marker =>
        (marker.getTooltip()?.getContent() as HTMLElement)?.textContent?.includes("设备实时位置")).at(-1)!;
      expect(domesticGps.getLatLng()).toMatchObject({ lat: 32.257632050264384, lng: 111.59570871340325 });
      expect(fix).toMatchObject({ latitude: 32.26, longitude: 111.59 });
      fireEvent.click(screen.getByRole("button", { name: "全程" }));
      setView.mockClear();
      view.rerender(<RailMap {...props} fix={{ ...fix, latitude: 32.261, timestamp: now + 1000 }} />);
      expect(setView).not.toHaveBeenCalled();
      view.rerender(<RailMap {...props} fix={{ ...fix, timestamp: now - 31000 }} />);
      expect(screen.getByRole("button", { name: "当前位置" })).toBeDisabled();
      expect(screen.getByText("本车次停靠站")).toBeInTheDocument();
      const simulated = circleMarker.mock.results.map(result => result.value as L.CircleMarker).find(marker =>
        (marker.getTooltip()?.getContent() as HTMLElement)?.textContent?.includes("站间模拟位置 · 未沿铁路径路"));
      expect(simulated).toBeUndefined(); expect(polyline).not.toHaveBeenCalled();
      view.unmount();
    } finally {
      Object.assign(L.Browser, original);
      clock.mockRestore(); setView.mockRestore(); polyline.mockRestore(); circleMarker.mockRestore();
    }
  });
  it("retains the physical center and zoom when changing coordinate systems, without fitting the route again", () => {
    const original = { canvas: L.Browser.canvas, svg: L.Browser.svg };
    Object.assign(L.Browser, { canvas: false, svg: true });
    const mapFactory = vi.spyOn(L, "map"), fitBounds = vi.spyOn(L.Map.prototype, "fitBounds");
    const journey = parseJourney(k123, "K123", "2026-09-29");
    const stations = parseRailwayMap(k123Map, journey).stations.map(point => point ? gcjToWgs84(point) : null);
    const view = render(<RailMap journey={journey} stations={stations} route={null} position={null} fix={null} match={null} gpsEnabled={false} />);
    try {
      const instance = mapFactory.mock.results.at(-1)!.value as L.Map;
      instance.setView([22.986266927096015, 113.27432368730659], 15, { animate: false });
      const fits = fitBounds.mock.calls.length;
      fireEvent.click(screen.getByRole("button", { name: "卫星图" }));
      expect(instance.getCenter().lat).toBeCloseTo(22.989, 6);
      expect(instance.getCenter().lng).toBeCloseTo(113.269, 6);
      expect(instance.getZoom()).toBe(15);
      fireEvent.click(screen.getByRole("button", { name: "2D 地图" }));
      expect(instance.getCenter().lat).toBeCloseTo(22.986266927096015, 6);
      expect(instance.getCenter().lng).toBeCloseTo(113.27432368730659, 6);
      expect(instance.getZoom()).toBe(15);
      expect(fitBounds).toHaveBeenCalledTimes(fits);
    } finally { view.unmount(); Object.assign(L.Browser, original); mapFactory.mockRestore(); fitBounds.mockRestore(); }
  });
  it("reports blocked or stalled tile requests and lets the user retry or choose the backup", () => {
    vi.useFakeTimers();
    const factory = vi.spyOn(L, "tileLayer");
    const view = render(<RailMap journey={null} route={null} position={null} fix={null} match={null} gpsEnabled={false} />);
    try {
      fireEvent.click(screen.getByRole("button", { name: "2D 地图" }));
      const layer = factory.mock.results.at(-1)!.value as L.TileLayer;
      act(() => { layer.fire("loading"); vi.advanceTimersByTime(15000); });
      expect(screen.getByRole("status")).toHaveTextContent(/高德地图.*超时/);
      fireEvent.click(screen.getByRole("button", { name: "重试底图" }));
      expect(screen.queryByRole("status")).toBeNull();
      const retried = factory.mock.results.at(-1)!.value as L.TileLayer;
      act(() => { retried.fire("tileerror"); retried.fire("tileerror"); });
      fireEvent.click(screen.getByRole("button", { name: "切回铁路线路图" }));
      expect(screen.getByRole("button", { name: "铁路线路图" })).toHaveAttribute("aria-pressed","true");
      expect(factory).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole("status")).toBeNull();
    } finally { view.unmount(); factory.mockRestore(); vi.useRealTimers(); }
  });
});
