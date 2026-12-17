import { railAuthenticated } from "./rail-auth-fixture";
import { describe, expect, it } from "vitest";
import { lookupUrbanFare, urbanFareCoverage } from "../lib/urban-fares";
import { onRequestPost as endpoint } from "../../functions/api/urban-fare";
const onRequestPost = async ({ request }: { request: Request }) => endpoint(await railAuthenticated(request));
import matrix from "../lib/urban-fares-guangzhou.json";
import { loadUrbanRail } from "../lib/urban-rail";

const stops = ["广州南站", "石壁", "会江", "南浦", "洛溪", "南洲", "东晓南", "江泰路", "昌岗", "江南西", "市二宫", "海珠广场", "公园前", "纪念堂", "越秀公园", "广州火车站"];
const ride = { lineId: "7390450", line: "地铁 2号线：广州南站 -> 嘉禾望岗", mode: "subway", operator: "广州地铁运营集团有限公司", from: stops[0], to: stops.at(-1)!, stops };
const query = { city: "广州", date: matrix.checkedAt.slice(0, 10), route: { id: "urban:IZQ/urban:GZ/7390450", rides: [ride] } };

describe("verified official urban fares", () => {
  it("returns the exact official OD cell with provenance and route/date binding", () => {
    const result = lookupUrbanFare(query);
    expect(result.quote).toMatchObject({ amount: 6, currency: "CNY", kind: "operator", from: "广州南站", to: "广州火车站", operator: ride.operator, routeId: query.route.id, routeDate: query.date, ticket: "成人普通单程票", live: false });
    expect(result.quote?.evidence[0]).toMatchObject({ cell: "AA47", reverseCell: "AP32", sha256: "85bfeac45f393dd3590cdc3f4f029b871e32f194bbe6b6274bc297ae0170790f" });
    expect(result.quote?.evidence[1]).toMatchObject({ cell: "AA43", reverseCell: "AP28", sha256: "67da7c876703552e919284c54cd3d108d2049d9ca097d4a58cd5e0bc12669544" });
    expect(result.quote?.checkedAt).toBe(matrix.checkedAt);
  });
  it("accepts the explicitly known station alias and verified reverse direction", () => {
    const reverse = { ...ride, lineId: "7390451", from: ride.to, to: "广州南", stops: [...stops].reverse().map(name => name === "广州南站" ? "广州南" : name) };
    expect(lookupUrbanFare({ ...query, city: "广州市", route: { id: "reverse", rides: [reverse] } }).quote).toMatchObject({ amount: 6, from: "广州火车站", to: "广州南站", routeId: "reverse" });
  });
  it("never extrapolates dates, cities, operators, modes, OD pairs or paths", () => {
    for (const changed of [{ city: "佛山" }, { date: "2027-12-09" }, { date: "2025-09-29" }]) expect(lookupUrbanFare({ ...query, ...changed }).quote).toBeNull();
    for (const changed of [{ operator: "佛山市地铁运营有限公司" }, { operator: undefined }, { mode: "bus" }, { from: "广州站" }, { to: "广州东站" }, { line: "地铁22号线" }, { stops: [ride.to, ride.from] }, { stops: [...stops, "三元里"] }]) {
      expect(lookupUrbanFare({ ...query, route: { ...query.route, rides: [{ ...ride, ...changed }] } }).quote).toBeNull();
    }
    expect(lookupUrbanFare({ ...query, route: { id: "extra", rides: [ride, ride] } }).quote).toBeNull();
    expect(urbanFareCoverage[0].limitation).toContain("全国");
  });
  it("fails closed on malformed data and returns independent quote objects", () => {
    for (const value of [null, {}, { ...query, date: "2026-02-30" }, { ...query, route: { id: "x", rides: [null] } }]) expect(lookupUrbanFare(value).quote).toBeNull();
    const first = lookupUrbanFare(query).quote!;
    first.evidence[0].cell = "wrong";
    expect(lookupUrbanFare(query).quote?.evidence[0].cell).toBe("AA47");
  });
  it("prices a multi-line paid journey once using the official OD matrix", () => {
    const first = matrix.lines["七号线"].slice(8, 21), second = matrix.lines["十三号线"].slice(24, 32);
    const result = lookupUrbanFare({ ...query, route: { id: "metro7-13", rides: [
      { ...ride, line: "地铁7号线", from: first[0], to: first.at(-1)!, stops: first },
      { ...ride, line: "地铁13号线", from: second[0], to: second.at(-1)!, stops: second },
    ] } });
    expect(result.quote).toMatchObject({ amount: 9, from: "广州南站", to: "新塘" });
    expect(matrix.stations).toHaveLength(357);
    expect(matrix.matrix.every(row => row.length === matrix.stations.length)).toBe(true);
  });
  it("quotes the actual bundled Guangzhou routes rather than only synthetic inputs", async () => {
    const planner = await loadUrbanRail();
    const origin = { name: "广州南", code: "IZQ", city: "广州", pinyin: "" };
    for (const [name, code, amount] of [["广州", "GZQ", 6], ["广州新塘", "XWQ", 9]] as const) {
      const route = planner.route(origin, { name, code, city: "广州", pinyin: "" });
      expect(route).not.toBeNull();
      expect(lookupUrbanFare({ ...query, route }).quote?.amount, JSON.stringify(route?.rides)).toBe(amount);
    }
  });
});

describe("urban fare endpoint", () => {
  const request = (body: unknown) => new Request("https://example.test/api/urban-fare", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  it("serves the same verified quote and discloses unsupported coverage", async () => {
    const response = await onRequestPost({ request: request(query) });
    expect(response.status).toBe(200);
    expect((await response.json()).quote.amount).toBe(6);
    const missing = await onRequestPost({ request: request({ ...query, city: "尚未接入的测试城市" }) });
    expect(missing.status).toBe(200);
    expect((await missing.json()).quote).toBeNull();
  });
  it("rejects malformed, oversized, duplicate and external-source inputs", async () => {
    for (const body of [{}, { ...query, url: "https://evil.test" }, { ...query, route: { id: "x", rides: [null] } }]) expect((await onRequestPost({ request: request(body) })).status).toBe(400);
    expect((await onRequestPost({ request: new Request("https://example.test", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{" }) })).status).toBe(400);
    expect((await onRequestPost({ request: request({ ...query, padding: "a".repeat(17000) }) })).status).toBe(413);
    expect((await onRequestPost({ request: new Request("https://example.test", { method: "POST", headers: { "Content-Type": "text/plain" }, body: "{}" }) })).status).toBe(415);
  });
});

it("prices the actual cross-city Foshan Line 2 data in both directions", async () => {
  const { default: network } = await import("../data/urban-rail-network.json");
  const names = new Map(network.stops.map(stop => [stop.id, stop.name]));
  for (const [id, city] of [["13604443", "广州"], ["13604444", "佛山"]] as const) {
    const line = network.lines.find(line => line.id === id)!;
    const stops = line.stops.map(stop => names.get(stop)!);
    const segment = { lineId: id, line: line.name, mode: line.mode, operator: line.operator, from: stops[0], to: stops.at(-1)!, stops };
    const route = { id: "cross-city-" + id, rides: [segment] };
    expect(lookupUrbanFare({ ...query, city, route }).quote).toMatchObject({ amount: 7, currency: "CNY", operator: "佛山市地铁运营有限公司" });
    expect(lookupUrbanFare({ ...query, city: "北京", route }).quote).toBeNull();
    expect(lookupUrbanFare({ ...query, city, route: { ...route, rides: [{ ...segment, operator: "广州地铁" }] } }).quote).toBeNull();
  }
});

it("accepts a Foshan city hint on the shared Guangfo line", () => {
  const stops = ["新城东", "东平", "世纪莲", "澜石", "魁奇路"];
  const route = { id: "guangfo", rides: [{ ...ride, lineId: "7944797", line: "地铁 广佛线：新城东 → 沥滘", from: stops[0], to: stops.at(-1)!, stops }] };
  expect(lookupUrbanFare({ ...query, city: "佛山地铁", route }).quote?.amount).toBeGreaterThan(0);
});
