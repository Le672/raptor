import { afterEach, expect, it, vi } from "vitest";
import { renderHook, waitFor, cleanup } from "@testing-library/react";
import { requestUrbanFare, urbanFareCity } from "../lib/urban-fare-client";
import { useUrbanFareQuotes } from "../hooks/useUrbanFareQuotes";
import type { FareTask } from "../lib/urban-fare-client";
const task = (key: string): FareTask => ({ key, date: "2026-12-09", city: "北京", route: { id: key, rides: [{ lineId: "4", line: "4号线", mode: "subway", from: "北京南站", to: "西单", stops: ["北京南站", "西单"], minutes: 20 }], minutes: 20, walkingMinutes: 0, waitingMinutes: 0, transferMinutes: 0, fare: null, estimated: true, operationVerified: false, note: "" } });
const response = (id: string, amount = 4, currency = "CNY") => Response.json({ quote: { amount, currency, source: "官方查询", routeId: id, routeDate: "2026-12-09", checkedAt: "2026-12-09T00:00:00Z", url: "https://map.bjsubway.com/" } });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it("recognizes traditional-script Hong Kong and Macau network names", () => {
  expect(urbanFareCity("港鐵")).toBe("香港");
  expect(urbanFareCity("澳門輕軌")).toBe("澳门");
  expect(urbanFareCity("广州市轨道交通")).toBe("广州市");
});
it("normalizes the provided urban endpoint area as well as inferred network names", async () => {
  const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
    expect(JSON.parse(String(init?.body)).city).toBe("北京");
    return response("area-hint");
  });
  vi.stubGlobal("fetch", fetcher);
  expect((await requestUrbanFare({ ...task("area-hint"), city: "北京地铁" }, new AbortController().signal)).quote?.amount).toBe(4);
});
it("automatically prices repeated transfer segments once", async () => {
  const fetcher = vi.fn<typeof fetch>(async () => response("dedup"));
  vi.stubGlobal("fetch", fetcher);
  const tasks = [task("dedup"), task("dedup")];
  const { result } = renderHook(() => useUrbanFareQuotes(tasks, 1));
  await waitFor(() => expect(result.current.dedup?.quote?.amount).toBe(4));
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("ignores the previous query's late response after changing journeys", async () => {
  let finish: ((response: Response) => void) | undefined;
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (_input, init) => {
    const body = JSON.parse(String(init?.body));
    return body.route.id === "old" ? new Promise<Response>(resolve => { finish = resolve; }) : response("new", 8);
  }));
  const { result, rerender } = renderHook(({ tasks, scope }) => useUrbanFareQuotes(tasks, scope), { initialProps: { tasks: [task("old")], scope: 1 } });
  await waitFor(() => expect(finish).toBeDefined());
  rerender({ tasks: [task("new")], scope: 2 });
  await waitFor(() => expect(result.current.new?.quote?.amount).toBe(8));
  finish!(response("old", 4));
  await waitFor(() => expect(result.current.old).toBeUndefined());
});
it("accepts original-currency quotes while rejecting wrong route, date or amount", async () => {
  for (const [id, quote] of [["wrong-route", { routeId: "other" }], ["wrong-date", { routeDate: "2025-01-01" }], ["no-amount", { amount: null }], ["no-currency", { currency: "USD" }]] as const) {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ quote: { amount: 4, currency: "CNY", source: "官方", routeId: id, routeDate: "2026-12-09", ...quote } })));
    expect((await requestUrbanFare(task(id), new AbortController().signal)).quote).toBeNull();
  }
  vi.stubGlobal("fetch", vi.fn(async () => response("hkd", 5, "HKD")));
  expect((await requestUrbanFare(task("hkd"), new AbortController().signal)).quote).toMatchObject({ amount: 5, currency: "HKD" });
});
it("retains completed prices when cancellation stops the remaining lookups", async () => {
  const fetcher = vi.fn<typeof fetch>(async () => response("retained"));
  vi.stubGlobal("fetch", fetcher);
  const { result, rerender } = renderHook(({ tasks, stopped }) => useUrbanFareQuotes(tasks, 10, stopped), { initialProps: { tasks: [task("retained")], stopped: false } });
  await waitFor(() => expect(result.current.retained?.quote?.amount).toBe(4));
  rerender({ tasks: [task("retained"), task("cancelled")], stopped: true });
  expect(result.current.retained.quote?.amount).toBe(4);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("recovers a temporarily busy fare lookup without losing the quote", async () => {
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ quote: null, reason: "繁忙" }, { status: 503, headers: { "Retry-After": "0" } }))
    .mockResolvedValueOnce(response("temporary"));
  vi.stubGlobal("fetch", fetcher);
  const result = await requestUrbanFare(task("temporary"), new AbortController().signal);
  expect(result.quote?.amount).toBe(4);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("does not retry fares that are unavailable for the route or requests rejected as invalid", async () => {
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ quote: null, reason: "暂无公开票价" }))
    .mockResolvedValueOnce(Response.json({ error: "站序无效" }, { status: 400 }));
  vi.stubGlobal("fetch", fetcher);
  expect(await requestUrbanFare(task("not-covered"), new AbortController().signal)).toEqual({ quote: null, reason: "暂无公开票价" });
  await expect(requestUrbanFare(task("invalid-request"), new AbortController().signal)).rejects.toThrow("站序无效");
  expect(fetcher).toHaveBeenCalledTimes(2);
});
