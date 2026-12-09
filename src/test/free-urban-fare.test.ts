import { afterEach, expect, it, vi } from "vitest";
import { quoteFreeUrbanFare } from "../../functions/_lib/free-urban-fare";
const query = { city: "北京", date: "2026-12-09", route: { id: "beijing", rides: [{ lineId: "metro4", line: "地铁4号线", mode: "subway", from: "北京南站", to: "北京西站", stops: ["北京南站", "北京西站"], minutes: 20 }] } };
afterEach(() => vi.unstubAllGlobals());
it("reads the official Beijing fare without a key, preserving query identity", async () => {
  const fetcher = vi.fn<typeof fetch>(async () => Response.json({ result: "success", price: 4, fangan: [{ p: [[["04", "北京南站"], ["07", "北京西站"]]] }] }));
  const result = await quoteFreeUrbanFare(query, fetcher as typeof fetch);
  expect(result.quote).toMatchObject({ amount: 4, currency: "CNY", source: "北京地铁官方票价查询", routeId: "beijing", routeDate: query.date, from: "北京南站", to: "北京西站" });
  const url = new URL(String(fetcher.mock.calls[0][0]));
  expect(url.hostname).toBe("map.bjsubway.com");
  expect(url.searchParams.get("start")).toBe("北京南站");
  expect(url.searchParams.has("key")).toBe(false);
});
it("does not turn empty, partial, non-JSON or mismatched official results into a fare", async () => {
  for (const body of [{ result: "success", price: null }, { result: "success", price: "" }, { result: "failed", price: 4 }, { result: "success", price: 4, fangan: [{ p: [[["04", "西单"], ["07", "北京西站"]]] }] }]) {
    const result = await quoteFreeUrbanFare(query, vi.fn(async () => Response.json(body)) as typeof fetch);
    expect(result.quote).toBeNull();
  }
  expect((await quoteFreeUrbanFare(query, vi.fn(async () => new Response("<html>error</html>")) as typeof fetch)).quote).toBeNull();
});
it("declines unsupported modes and avoids arbitrary upstream addresses", async () => {
  const fetcher = vi.fn();
  expect((await quoteFreeUrbanFare({ ...query, city: "https://evil.test" }, fetcher)).quote).toBeNull();
  expect((await quoteFreeUrbanFare({ ...query, route: { ...query.route, rides: [{ ...query.route.rides[0], mode: "bus" }] } }, fetcher)).quote).toBeNull();
  expect(fetcher).not.toHaveBeenCalled();
});
it("uses official Shanghai codes but checks returned station names and current prices", async () => {
  const request = { ...query, city: "上海", route: { id: "shanghai", rides: [{ ...query.route.rides[0], from: "虹桥火车站", to: "上海火车站", stops: ["虹桥火车站", "上海火车站"] }] } };
  const fetcher = vi.fn<typeof fetch>(async () => Response.json({ startStName: "虹桥火车站", endStName: "上海火车站", pathList: [{ price: "7" }], price: "0" }));
  const result = await quoteFreeUrbanFare(request, fetcher);
  expect(result.quote).toMatchObject({ amount: 7, source: "上海地铁官方票价查询" });
  expect(new URL(String(fetcher.mock.calls[0][0])).searchParams.get("startId")).toBe("1041");
  expect((await quoteFreeUrbanFare(request, vi.fn(async () => Response.json({ startStName: "人民广场", endStName: "上海火车站", pathList: [{ price: "3" }] })) as typeof fetch)).quote).toBeNull();
});
it("never certifies a Shanghai maglev or suburban journey with an ordinary metro fare", async () => {
  const fetcher = vi.fn<typeof fetch>(async () => Response.json({ startStName: "龙阳路", endStName: "浦东1号2号航站楼", pathList: [{ price: "6" }] }));
  for (const [mode, line] of [["maglev", "磁浮线"], ["suburban", "机场联络线"], ["subway", "机场联络线"]]) {
    const result = await quoteFreeUrbanFare({ ...query, city: "上海", route: { id: "separate-product", rides: [{ ...query.route.rides[0], mode, line, from: "龙阳路", to: "浦东1号2号航站楼", stops: ["龙阳路", "浦东1号2号航站楼"] }] } }, fetcher);
    expect(result.quote).toBeNull();
  }
  expect(fetcher).not.toHaveBeenCalled();
});
