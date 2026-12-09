import { describe, expect, it, vi } from "vitest";
import { quoteNamedMetroFare } from "../../functions/_lib/free-metro-name-fares";

it("keeps Fuzhou ordinary fares separate from Binhai express products", async () => {
  const rows = [{ startStation: "南门兜", endStation: "三叉街", price: "3", isFast: "0" }, { startStation: "南门兜", endStation: "三叉街", price: "19", isFast: "1" }];
  const result = await quoteNamedMetroFare("福州", "南门兜", "三叉街", async () => Response.json({ code: 200, data: { rows } }));
  expect(result?.amount).toBe(3);
});

type Fixture = {
  city: string;
  from: string;
  to: string;
  endpoint: string;
  referer: string;
  method: string;
  encoding: "query" | "form" | "json";
  params: Record<string, string | number>;
  amount: number;
  source: string;
  body: (price: unknown, from?: string, to?: string) => unknown;
  failure: unknown;
  alternatives?: (prices: unknown[], from?: string, to?: string) => unknown;
};

const fixtures: Fixture[] = [
  {
    city: "成都", from: "天府广场", to: "骡马市", amount: 2,
    endpoint: "https://www.chengdurail.com/system/resource/cddt/getTravel.jsp",
    referer: "https://www.chengdurail.com/xccxjgy.jsp?urltype=tree.TreeTempUrl&wbtreeid=2142",
    method: "POST", encoding: "form", params: { startStation: "天府广场", endStation: "骡马市" },
    source: "成都轨道交通官方票价查询",
    body: (price, from = "天府广场", to = "骡马市") => ({ code: 0, data: [{ actStation: from, endStation: to, price }] }),
    alternatives: (prices, from = "天府广场", to = "骡马市") => ({ code: 0, data: prices.map(price => ({ actStation: from, endStation: to, price })) }),
    failure: { code: 1, data: [{ actStation: "天府广场", endStation: "骡马市", price: 2 }] },
  },
  {
    city: "重庆", from: "较场口", to: "小什字", amount: 2,
    endpoint: "https://www.cqmetro.cn/Front/html/TakeLine!queryYsTakeLine.action",
    referer: "https://www.cqmetro.cn/xcgh/", method: "GET", encoding: "query",
    params: { "entity.startStaName": "较场口", "entity.endStaName": "小什字" },
    source: "重庆轨道交通官方票价查询",
    body: (price, from = "较场口", to = "小什字") => ({ success: true, result: [{ startStaName: from, endStaName: to, price }] }),
    alternatives: (prices, from = "较场口", to = "小什字") => ({ success: true, result: prices.map(price => ({ startStaName: from, endStaName: to, price })) }),
    failure: { success: false, result: [{ startStaName: "较场口", endStaName: "小什字", price: 2 }] },
  },
  {
    city: "福州", from: "南门兜", to: "三叉街", amount: 3,
    endpoint: "https://www.fzmtr.com/api/system/way/list", referer: "https://www.fzmtr.com/services/routeQuery",
    method: "GET", encoding: "query", params: { startStation: "南门兜", endStation: "三叉街", pageNum: "1", pageSize: "10" },
    source: "福州地铁官方票价查询",
    body: (price, from = "南门兜", to = "三叉街") => ({ code: 200, data: { rows: [{ startStation: from, endStation: to, price }] } }),
    alternatives: (prices, from = "南门兜", to = "三叉街") => ({ code: 200, data: { rows: prices.map(price => ({ startStation: from, endStation: to, price })) } }),
    failure: { code: 500, data: { rows: [{ startStation: "南门兜", endStation: "三叉街", price: 3 }] } },
  },
  {
    city: "杭州", from: "武林广场", to: "龙翔桥", amount: 2,
    endpoint: "https://www.hzmetro.com/api/operation/fare", referer: "https://www.hzmetro.com/",
    method: "POST", encoding: "form", params: { startStationName: "武林广场", endStationName: "龙翔桥" },
    source: "杭州地铁官方票价查询",
    body: (price, from, to) => ({ code: 0, ok: true, data: price, ...(from === undefined && to === undefined ? {} : { startStationName: from, endStationName: to }) }),
    failure: { code: 0, ok: false, data: "2" },
  },
  {
    city: "青岛", from: "青岛站", to: "青岛北站", amount: 4,
    endpoint: "https://www.qd-metro.com/data/execute.php", referer: "https://www.qd-metro.com/",
    method: "POST", encoding: "form", params: { act: "pjSearch", sfz: "青岛站", zdz: "青岛北站" },
    source: "青岛地铁官方票价查询",
    body: (price, from, to) => from !== undefined || to !== undefined ? { price, sfz: from, zdz: to } : `${String(price)}|票价`,
    failure: "4|查询失败",
  },
  {
    city: "武汉", from: "循礼门", to: "江汉路", amount: 2,
    endpoint: "https://advh5.whrtmpay.com/lmap/route", referer: "https://www.wuhanrt.com/",
    method: "POST", encoding: "json", params: { startStationName: "循礼门", endStationName: "江汉路", jsVersion: 3 },
    source: "武汉地铁官方票价查询",
    body: (price, from = "循礼门", to = "江汉路") => ({ success: true, rtCode: "0000", rtData: { buslist: [{ amount: price, segmentBoList: [{ startname: from, endname: to }] }] } }),
    alternatives: (prices, from = "循礼门", to = "江汉路") => ({ success: true, rtCode: "0000", rtData: { buslist: prices.map(amount => ({ amount, segmentBoList: [{ startname: from, endname: to }] })) } }),
    failure: { success: false, rtCode: "0000", rtData: { buslist: [{ amount: "2.0", segmentBoList: [{ startname: "循礼门", endname: "江汉路" }] }] } },
  },
];

describe.each(fixtures)("$city name-based official fares", fixture => {
  it("returns the verified price using the exact protocol in one bounded request", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json(fixture.body(String(fixture.amount))));
    const result = await quoteNamedMetroFare(fixture.city, fixture.from, fixture.to, fetcher);
    expect(result).toMatchObject({ amount: fixture.amount, source: fixture.source });
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [input, init] = fetcher.mock.calls[0];
    const url = new URL(String(input));
    expect(`${url.origin}${url.pathname}`).toBe(fixture.endpoint);
    expect(result?.url).toBe(url.href);
    expect(init?.method ?? "GET").toBe(fixture.method);
    expect(init?.redirect).toBe("manual");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    const headers = new Headers(init?.headers);
    expect(headers.get("Referer")).toBe(fixture.referer);
    if (fixture.encoding === "json") {
      expect(headers.get("Content-Type")).toBe("application/json");
      expect(JSON.parse(String(init?.body))).toEqual(fixture.params);
    } else {
      if (fixture.encoding === "form") expect(headers.get("Content-Type")).toBe("application/x-www-form-urlencoded");
      const params = fixture.encoding === "query" ? url.searchParams : new URLSearchParams(String(init?.body));
      expect(Object.fromEntries(params)).toEqual(fixture.params);
    }
  });

  it.each([null, undefined, "", " ", "--", false, [], {}, -1, 0, "0", "2元", "0x2", "2e0", 2.001, Number.NaN, Number.POSITIVE_INFINITY].map(price => ({ price })))("rejects invalid or absent price $price", async ({ price }) => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json(fixture.body(price)));
    expect(await quoteNamedMetroFare(fixture.city, fixture.from, fixture.to, fetcher)).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("rejects unsuccessful business status", async () => {
    expect(await quoteNamedMetroFare(fixture.city, fixture.from, fixture.to, async () => Response.json(fixture.failure))).toBeNull();
  });

  it.each([["其他站", fixture.to], [fixture.from, "其他站"], [`${fixture.from}站`, fixture.to]])("rejects mismatched echoed endpoints %s → %s", async (from, to) => {
    expect(await quoteNamedMetroFare(fixture.city, fixture.from, fixture.to, async () => Response.json(fixture.body(fixture.amount, from, to)))).toBeNull();
  });

  it.each([403, 429, 500])("declines HTTP %i without retry", async status => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response("unavailable", { status }));
    expect(await quoteNamedMetroFare(fixture.city, fixture.from, fixture.to, fetcher)).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each([null, {}, [], "", { price: 2 }, { success: true }, { code: 0 }].map(payload => ({ payload })))("rejects incomplete payload $payload", async ({ payload }) => {
    expect(await quoteNamedMetroFare(fixture.city, fixture.from, fixture.to, async () => Response.json(payload))).toBeNull();
  });

  if (fixture.alternatives) {
    it("accepts multiple paths only when all valid prices agree", async () => {
      expect(await quoteNamedMetroFare(fixture.city, fixture.from, fixture.to, async () => Response.json(fixture.alternatives!([fixture.amount, String(fixture.amount)])))).toMatchObject({ amount: fixture.amount });
    });
    it.each([[2, 3], [2, null], [2, ""], [2, 0], []].map(prices => ({ prices })))("declines conflicting or invalid path prices $prices", async ({ prices }) => {
      expect(await quoteNamedMetroFare(fixture.city, fixture.from, fixture.to, async () => Response.json(fixture.alternatives!(prices)))).toBeNull();
    });
    it("rejects a different destination even when both paths quote the same price", async () => {
      expect(await quoteNamedMetroFare(fixture.city, fixture.from, fixture.to, async () => Response.json(fixture.alternatives!([fixture.amount, fixture.amount], fixture.from, "其他站")))).toBeNull();
    });
  }
});

it.each([["北京", "北京南站", "北京西站"], ["https://evil.test", "甲", "乙"], ["杭州", "", "龙翔桥"], ["杭州", "武林广场", "武林广场"], ["成都", "天府广场", " "]])("rejects unsupported/degenerate input %s %s %s without a request", async (city, from, to) => {
  const fetcher = vi.fn<typeof fetch>();
  expect(await quoteNamedMetroFare(city, from, to, fetcher)).toBeNull();
  expect(fetcher).not.toHaveBeenCalled();
});

it("accepts a city suffix without stripping station-name suffixes", async () => {
  const fetcher = vi.fn<typeof fetch>(async () => Response.json("4|票价"));
  expect(await quoteNamedMetroFare("青岛市", "青岛站", "青岛北站", fetcher)).toMatchObject({ amount: 4 });
  expect(new URLSearchParams(String(fetcher.mock.calls[0][1]?.body)).get("sfz")).toBe("青岛站");
});

it.each(["<html>blocked</html>", "{bad json"])("returns null for invalid JSON %s", async body => {
  expect(await quoteNamedMetroFare("杭州", "武林广场", "龙翔桥", async () => new Response(body))).toBeNull();
});

it("returns null when transport fails without retry", async () => {
  const fetcher = vi.fn<typeof fetch>(async () => { throw new Error("TLS failed"); });
  expect(await quoteNamedMetroFare("杭州", "武林广场", "龙翔桥", fetcher)).toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("requires both Hangzhou and Wuhan business status fields to succeed", async () => {
  expect(await quoteNamedMetroFare("杭州", "武林广场", "龙翔桥", async () => Response.json({ code: 500, ok: true, data: "2" }))).toBeNull();
  expect(await quoteNamedMetroFare("武汉", "循礼门", "江汉路", async () => Response.json({ success: true, rtCode: "9999", rtData: { buslist: [{ amount: "2.0", segmentBoList: [{ startname: "循礼门", endname: "江汉路" }] }] } }))).toBeNull();
});

it("rejects missing or discontinuous Wuhan route legs", async () => {
  for (const segmentBoList of [[], [{ startname: "循礼门" }], [{ startname: "循礼门", endname: "中间站" }, { startname: "其他站", endname: "江汉路" }]]) {
    expect(await quoteNamedMetroFare("武汉", "循礼门", "江汉路", async () => Response.json({ success: true, rtCode: "0000", rtData: { buslist: [{ amount: "2.0", segmentBoList }] } }))).toBeNull();
  }
});

it("rejects a partial Fuzhou page that could hide conflicting services", async () => {
  expect(await quoteNamedMetroFare("福州", "南门兜", "三叉街", async () => Response.json({ code: 200, data: { total: 11, rows: [{ startStation: "南门兜", endStation: "三叉街", price: 3 }] } }))).toBeNull();
});
