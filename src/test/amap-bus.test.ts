import { afterEach, describe, expect, it, vi } from "vitest";
import { decodeAmapBusRoute, fetchAmapBusRoute } from "../../functions/_lib/amap-bus";

const line = {
  id: "bus-1", name: "机场快线1号线(机场--南站)", type: "普通公交线路",
  departure_stop: { name: "机场公交总站" }, arrival_stop: { name: "南站公交总站" },
  via_num: "2", via_stops: [{ name: "中心医院" }, { name: "开发区管委会" }], duration: "600",
};
const payload = (segments: unknown[] = [
  { walking: { cost: { duration: "180" } }, bus: { buslines: [line] }, railway: [], taxi: [] },
  { walking: { duration: "60" } },
], fare?: string) => ({ status: "1", route: { transits: [{ cost: { duration: "900", transit_fee: fare }, segments }] } });

afterEach(() => vi.unstubAllGlobals());

describe("optional AMap bus provider", () => {
  it("preserves full names and stop order, explicit fare and provider-supplied timing", () => {
    const route = decodeAmapBusRoute(payload(undefined, "3.50"));
    expect(route).toMatchObject({ walkingMinutes: 4, waitingMinutes: 1, minutes: 15, fare: 3.5, operationVerified: false });
    expect(route?.rides).toMatchObject([{ mode: "bus", line: line.name, stops: ["机场公交总站", "中心医院", "开发区管委会", "南站公交总站"] }]);
  });
  it("does not invent fare or omitted intermediate stops", () => {
    const route = decodeAmapBusRoute(payload([{ bus: { buslines: [{ ...line, via_stops: [] }] } }]));
    expect(route?.fare).toBeNull();
    expect(route?.rides[0].stops).toEqual(["机场公交总站", "南站公交总站"]);
    expect(route?.rides[0].hours).toBeUndefined();
  });
  it.each([{ railway: { name: "G123" } }, { taxi: { distance: "50" } }, { bus: { buslines: [{ ...line, type: "地铁线路" }] } }, { ferry: { name: "摆渡" } }])(
    "rejects routes with non-bus transport (%j)", segment => {
      expect(decodeAmapBusRoute(payload([{ bus: { buslines: [line] }, ...segment }]))).toBeNull();
    },
  );
  it("converts real station coordinates and supplies both resolved citycodes to the fixed v5 endpoint", async () => {
    const fetchMock = vi.fn(async (url: URL, init: RequestInit) => {
      expect(url.origin).toBe("https://restapi.amap.com");
      expect(init.redirect).toBe("error");
      expect(init.signal).toBeInstanceOf(AbortSignal);
      if (url.pathname.includes("convert")) {
        expect(url.searchParams.get("locations")).toBe("113.264400,23.129100|114.057900,22.543100");
        return Response.json({ status: "1", locations: "113.27,23.12;114.06,22.54" });
      }
      if (url.pathname.includes("regeo")) {
        const citycode = url.searchParams.get("location")?.startsWith("113.") ? "020" : "0755";
        return Response.json({ status: "1", regeocode: { addressComponent: { citycode } } });
      }
      expect(url.pathname).toBe("/v5/direction/transit/integrated");
      expect(Object.fromEntries(url.searchParams)).toMatchObject({ city1: "020", city2: "0755", strategy: "5", show_fields: "cost" });
      return Response.json(payload());
    });
    vi.stubGlobal("fetch", fetchMock);
    await expect(fetchAmapBusRoute({ lon: 113.2644, lat: 23.1291 }, { lon: 114.0579, lat: 22.5431 }, "a".repeat(32))).resolves.toMatchObject({ minutes: 15 });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
  it("does not call AMap when unconfigured or invalid; quota errors degrade to null", async () => {
    const fetchMock = vi.fn(async () => Response.json({ status: "0", info: "DAILY_QUERY_OVER_LIMIT" }));
    vi.stubGlobal("fetch", fetchMock);
    const from = { lon: 113.2644, lat: 23.1291 };
    const to = { lon: 114.0579, lat: 22.5431 };
    await expect(fetchAmapBusRoute(from, to)).resolves.toBeNull();
    await expect(fetchAmapBusRoute({ ...from, lat: NaN }, to, "a".repeat(32))).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    await expect(fetchAmapBusRoute(from, to, "a".repeat(32))).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
