import { railAuthenticated } from "./rail-auth-fixture";
import { afterEach, describe, expect, it, vi } from "vitest";
import { busNetwork, cityMapUrl, planCityTransfer, resolveCityPoint, transferFeasibility } from "../lib/city-transit";
import { UrbanRailPlanner } from "../lib/urban-rail";
import type { UrbanNetwork } from "../lib/urban-rail-types";
import * as cityTransit from "../lib/city-transit";
import { onRequestGet as endpoint, transitBounds } from "../../functions/api/city-transit";
const onRequestGet = async ({ request }: { request: Request }) => endpoint(await railAuthenticated(request));

const from = { code: "AAA", name: "甲站", city: "测试市", pinyin: "" };
const to = { code: "BBB", name: "乙站", city: "测试市", pinyin: "" };
const anchors = [{ name: from.name, code: from.code, lat: 30, lon: 120 }, { name: to.name, code: to.code, lat: 30, lon: 120.04 }];
const nodes = [0, 1, 2, 3, 4].map(index => ({ type: "node", id: index + 1, lat: 30, lon: 120 + index * .01, tags: { name: `站${index + 1}` } }));
const relation = (id: number, stops: number[]) => ({ type: "relation", id, tags: { type: "route", route: "bus", ref: "12路", "public_transport:version": "2" }, members: stops.map(ref => ({ type: "node", ref, role: "stop" })) });
const payload = { elements: [...nodes, relation(10, [1, 2, 3, 4, 5])] };
const network = (): UrbanNetwork => busNetwork(payload, anchors, "测试市");
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe("concrete city transport", () => {
  it("preserves each relation's direction and all intermediate stops, never synthesizing the reverse", () => {
    const planner = new UrbanRailPlanner(network());
    const route = planner.route(from, to)!;
    expect(route.rides[0].stops).toEqual(["站1", "站2", "站3", "站4", "站5"]);
    expect(route.rides[0].line).toContain("站5方向");
    expect(route.minutes).toBeGreaterThan(0);
    expect(planner.route(to, from)).toBeNull();
    const both = busNetwork({ elements: [...payload.elements, relation(11, [5, 4, 3, 2, 1])] }, anchors, "测试市");
    expect(new UrbanRailPlanner(both).route(to, from)?.rides[0].stops).toEqual(["站5", "站4", "站3", "站2", "站1"]);
  });
  it("rejects missing coordinates, incomplete relations, ambiguous legacy directions and boarding restrictions", () => {
    expect(resolveCityPoint(from, [], {})).toBeNull();
    expect(resolveCityPoint(from, [...anchors, { ...anchors[0], lat: 35 }], {})).toBeNull();
    expect(resolveCityPoint(from, [], { AAA: { name: "另一站", coordinate: [120, 30] } })).toBeNull();
    expect(resolveCityPoint(from, [], { AAA: { name: from.name, coordinate: [120, 30] } })).toEqual({ lat: 30, lon: 120 });
    expect(busNetwork({ elements: [nodes[0], nodes[4], relation(10, [1, 2, 5])] }, anchors, "测试市").lines).toHaveLength(0);
    const legacy = relation(10, [1, 2, 5]); delete legacy.tags["public_transport:version"];
    expect(busNetwork({ elements: [...nodes, legacy] }, anchors, "测试市").lines).toHaveLength(0);
    const restricted = relation(10, [1, 2, 5]); restricted.members[1].role = "stop_exit_only";
    expect(busNetwork({ elements: [...nodes, restricted] }, anchors, "测试市").lines).toHaveLength(0);
  });
  it("prefers metro without requesting buses, and only falls back to an actual returned bus route", async () => {
    const bus = network();
    const metro = new UrbanRailPlanner({ ...bus, lines: bus.lines.map(line => ({ ...line, mode: "subway" })) });
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    expect((await planCityTransfer(from, to, metro))?.route?.rides[0].mode).toBe("subway");
    expect(fetchMock).not.toHaveBeenCalled();
    const empty = new UrbanRailPlanner({ ...bus, lines: [] });
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ route: null, reason: "未收录可用站序" })));
    const missing = await planCityTransfer(from, to, empty);
    expect(missing.route).toBeNull(); expect(missing.reason).toContain("站序");
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ route: new UrbanRailPlanner(bus).route(from, to), reason: "" })));
    expect((await planCityTransfer(from, to, empty)).route?.rides[0].mode).toBe("bus");
  });
  it("paces distinct station-pair queries rather than starting a burst of requests", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2099-12-11T09:00:00Z"));
    let finish!: (response: Response) => void;
    const unknown = () => new Response(JSON.stringify({ route: null, reason: "未收录" }));
    const fetchMock = vi.fn().mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve; }))
      .mockImplementationOnce(async () => unknown());
    vi.stubGlobal("fetch", fetchMock);
    const first = planCityTransfer({ ...from, code: "ABC" }, to, null);
    const second = planCityTransfer({ ...from, code: "ABD" }, to, null);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    finish(unknown());
    await first;
    await vi.advanceTimersByTimeAsync(1100);
    expect(await second).toMatchObject({ route: null, reason: "未收录" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("returns published buses in Huizhou without a metro network or a live Overpass call", async () => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    for (const [code, name, line] of [["KNA", "惠州南", "54路"], ["BOA", "博罗", "L3路"]] as const) {
      for (const [a, b] of [
        [{ code: "HUA", name: "惠州北" }, { code, name }],
        [{ code, name }, { code: "HUA", name: "惠州北" }],
      ]) {
        const params = new URLSearchParams({ from: a.code, fromName: a.name, to: b.code, toName: b.name, city: "惠州" });
        const response = await onRequestGet({ request: new Request(`https://cr.yukino.bond/api/city-transit?${params}`) });
        expect(response.status).toBe(200);
        const { route } = await response.json();
        expect(route?.rides[0]).toMatchObject({ line, mode: "bus", endpointsOnly: true });
        expect(route?.rides[0].from).toContain(a.name);
        expect(route?.rides[0].to).toContain(b.name);
        expect(route.sourceUrl).toMatch(/^https:\/\//);
        expect(route.fare).toBeNull();
        expect(route.operationVerified).toBe(false);
      }
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("accepts complete PTv2 platform ways when their ordered stop positions are unnamed", () => {
    const complete = relation(20, [1, 2, 3, 4, 5]);
    // The complete list uses boarding platforms mapped as areas rather than named stop nodes.
    const areas = nodes.map((n, i) => ({ type: "way", id: 101 + i, center: { lat: n.lat, lon: n.lon }, tags: n.tags }));
    const members = complete.members.flatMap((m, i) => [m, { type: "way", ref: 101 + i, role: "platform" }]);
    const elements = [...nodes.map(n => ({ ...n, tags: {} })), ...areas, { ...complete, members }];
    const planner = new UrbanRailPlanner(busNetwork({ elements }, anchors, "测试市"));
    expect(planner.route(from, to)?.rides[0].stops).toEqual(["站1", "站2", "站3", "站4", "站5"]);
    expect(planner.route(to, from)).toBeNull();
    const withoutMiddle = elements.filter(e => !(e.type === "way" && e.id === 103));
    expect(busNetwork({ elements: withoutMiddle }, anchors, "测试市").lines).toHaveLength(0);
  });
  it("offers precise Baidu name/city queries, not invented routes, and checks the railway entry reserve", () => {
    const url = new URL(cityMapUrl(from, to));
    expect(url.origin + url.pathname).toBe("https://api.map.baidu.com/direction");
    expect(url.searchParams.get("origin")).toBe("测试市 甲站");
    expect(url.searchParams.get("destination")).toBe("测试市 乙站");
    expect(url.searchParams.get("region")).toBe("测试市");
    expect(transferFeasibility(50, 69, 20)).toBe(false);
    expect(transferFeasibility(50, 70, 20)).toBe(true);
    expect(transferFeasibility(50, undefined, 20)).toBeNull();
  });
  it("rejects arbitrary targets, raw coordinates, invalid telecodes and excessive geographic bounds without fetching", async () => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    const params = new URLSearchParams({ from: "AAA", fromName: from.name, to: "BBB", toName: to.name, city: "测试市" });
    for (const extra of ["&url=https://example.com", "&lat=30", "&from=CCC"]) {
      expect((await onRequestGet({ request: new Request(`https://www.yukino.bond/api/city-transit?${params}${extra}`) })).status).toBe(400);
    }
    params.set("from", "https://example.com");
    expect((await onRequestGet({ request: new Request(`https://www.yukino.bond/api/city-transit?${params}`) })).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(transitBounds({ lat: 30, lon: 120 }, { lat: 35, lon: 120 })).toBeNull();
    expect(transitBounds({ lat: NaN, lon: 120 }, { lat: 30, lon: 120 })).toBeNull();
  });
  it("uses the secondary public source for upstream outages for any city", async () => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-09T09:00:00Z"));
    vi.spyOn(cityTransit, "cityCoordinateSources").mockResolvedValue({ anchors, coordinates: {} });
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response("upstream offline", { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(payload)));
    vi.stubGlobal("fetch", fetchMock);
    const params = new URLSearchParams({ from: from.code, fromName: from.name, to: to.code, toName: to.name, city: "其他无地铁城市" });
    const response = await onRequestGet({ request: new Request(`https://www.yukino.bond/api/city-transit?${params}`) });
    expect(response.status).toBe(200);
    expect((await response.json()).route.rides[0].mode).toBe("bus");
    expect(new URL(fetchMock.mock.calls[1][0]).hostname).toBe("maps.mail.ru");
  });
  it.each([429, 403, 200])("does not rotate sources on policy refusal or valid empty data (%i)", async status => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(`2026-12-09T${status === 429 ? "10" : status === 403 ? "11" : "12"}:00:00Z`));
    vi.spyOn(cityTransit, "cityCoordinateSources").mockResolvedValue({ anchors, coordinates: {} });
    const fetchMock = vi.fn().mockImplementation(async () => new Response(JSON.stringify({ elements: [] }), { status }));
    vi.stubGlobal("fetch", fetchMock);
    const params = new URLSearchParams({ from: from.code, fromName: from.name, to: to.code, toName: to.name, city: `不通地铁${status}` });
    const response = await onRequestGet({ request: new Request(`https://www.yukino.bond/api/city-transit?${params}`) });
    expect(response.status).toBe(status === 200 ? 200 : 503);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("TTL-caches completed requests, preserves unknown fares and refuses concurrent bursts", async () => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-10T09:00:00Z"));
    vi.spyOn(cityTransit, "cityCoordinateSources").mockResolvedValue({ anchors, coordinates: {} });
    let unblock!: () => void, entered!: () => void;
    const blocked = new Promise<void>(resolve => { unblock = resolve; });
    const started = new Promise<void>(resolve => { entered = resolve; });
    const fetchMock = vi.fn().mockImplementation(async () => { entered(); await blocked; return new Response(JSON.stringify(payload)); });
    vi.stubGlobal("fetch", fetchMock);
    const params = new URLSearchParams({ from: "AAA", fromName: from.name, to: "BBB", toName: to.name, city: "测试市" });
    const request = () => new Request(`https://www.yukino.bond/api/city-transit?${params}`);
    const first = onRequestGet({ request: request() });
    await started;
    const concurrent = await onRequestGet({ request: request() });
    unblock();
    const responses = [await first, concurrent];
    expect(responses.map(response => response.status)).toEqual([200, 429]);
    const result = await responses[0].json();
    expect(result.route.fare).toBeNull(); expect(result.route.operationVerified).toBe(false);
    expect(result.route.rides[0].stops).toEqual(["站1", "站2", "站3", "站4", "站5"]);
    expect((await onRequestGet({ request: request() })).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("https://overpass-api.de/api/interpreter");
    expect(fetchMock.mock.calls[0][1].body.get("data")).toMatch(/\[timeout:7\]\[maxsize:8388608\]/);
    params.set("city", "另一市");
    expect((await onRequestGet({ request: request() })).status).toBe(429);
    vi.setSystemTime(new Date("2026-12-10T16:00:00Z")); params.set("city", "测试市");
    expect((await onRequestGet({ request: request() })).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
