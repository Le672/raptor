import { describe, expect, it } from "vitest";
import { lookupUrbanBusFare, urbanBusFareCoverage } from "../lib/urban-bus-fares";

const stops = ["高新北地铁站D口", "海普瑞", "朗山路西", "直升机场", "通产集团（招呼站）", "豪威大厦西（招呼站）", "高新北地铁站D口"];
const ride = { lineId: "osm-b656", line: "B656线", mode: "bus", from: stops[0], to: stops[2], stops: stops.slice(0, 3) };
const query = { city: "深圳", date: "2026-12-09", route: { id: "bus-trip", rides: [ride] } };

describe("public Shenzhen bus announcement provider", () => {
  it("quotes the explicit flat fare, not an inferred minimum or distance estimate", () => {
    const quote = lookupUrbanBusFare(query).quote;
    expect(quote).toMatchObject({ amount: 1, currency: "CNY", routeId: "bus-trip", routeDate: query.date, live: false, operationVerified: false, ticket: "成人普通单次乘车公布原价（不含优惠）" });
    expect(quote?.evidence[0]).toMatchObject({ line: "B656线", amount: 1, charging: "flat-per-boarding", effectiveFrom: "2026-05-12", publishedAt: "2026-05-14", checkedAt: "2026-12-09", url: "https://www.sz.gov.cn/cn/xxgk/bmtx/content/post_12780908.html" });
    expect(quote?.evidence[0].applicability).toContain("工作日");
  });

  it("charges the same fare for a full circular journey with repeated terminal", () => {
    expect(lookupUrbanBusFare({ ...query, city: "深圳市", route: { id: "loop", rides: [{ ...ride, stops, to: stops.at(-1) }] } }).quote?.amount).toBe(1);
  });

  it("quotes the second explicitly published line at two yuan", () => {
    const second = { ...ride, line: "高峰专线84号", from: "大铲湾公交总站", to: "西岸花园", stops: ["大铲湾公交总站", "坪洲篮球公园", "富通城", "宝安一外初中部", "中英公学西", "豪业华庭", "深业新岸线西", "西岸花园"] };
    expect(lookupUrbanBusFare({ ...query, route: { id: "peak84", rides: [second] } }).quote).toMatchObject({ amount: 2, evidence: [{ line: "高峰专线84号", amount: 2 }] });
  });

  it("never prices a partly covered journey or invents transfer discounts", () => {
    expect(lookupUrbanBusFare({ ...query, route: { ...query.route, rides: [ride, { ...ride, line: "M312线" }] } }).quote).toBeNull();
    expect(lookupUrbanBusFare({ ...query, route: { ...query.route, rides: [ride, ride] } }).quote).toBeNull();
    const first = { ...ride, to: stops[1], stops: stops.slice(0, 2) };
    const second = { ...ride, from: stops[1], to: stops[2], stops: stops.slice(1, 3) };
    expect(lookupUrbanBusFare({ ...query, route: { id: "two-boardings", rides: [first, second] } }).quote).toMatchObject({ amount: 2, lines: ["B656线", "B656线"], evidence: [{ amount: 1 }, { amount: 1 }] });
  });

  it.each(["2026-05-11", "2026-12-10", "2027-01-01", "2026-02-30", "2026-13-01", "2026-2-01"])("fails closed for unverified or invalid date %s", date => {
    expect(lookupUrbanBusFare({ ...query, date }).quote).toBeNull();
  });

  it("rejects other cities, operators, modes, branches and unverified station paths", () => {
    expect(lookupUrbanBusFare({ ...query, city: "北京" }).quote).toBeNull();
    for (const change of [{ line: "B656支线" }, { line: "656路" }, { line: "M312线" }, { operator: "未经核验的公司" }, { mode: "subway" }, { from: "不存在" }, { to: stops[1] }, { stops: [...ride.stops].reverse() }, { stops: [stops[0], stops[2]] }, { stops: ["不存在", stops[2]] }]) {
      expect(lookupUrbanBusFare({ ...query, route: { ...query.route, rides: [{ ...ride, ...change }] } }).quote).toBeNull();
    }
  });

  it("rejects malformed runtime input without throwing", () => {
    for (const value of [null, [], {}, { ...query, date: 1 }, { ...query, route: null }, { ...query, route: { id: "x", rides: [null] } }, { ...query, route: { id: "x", rides: [] } }, { ...query, route: { id: "x", rides: [{ ...ride, stops: [1, 2] }] } }]) {
      expect(lookupUrbanBusFare(value).quote).toBeNull();
    }
  });

  it("returns independent evidence and explicitly limited coverage", () => {
    const first = lookupUrbanBusFare(query);
    first.quote!.evidence[0].amount = 999;
    first.coverage[0].lines.push("假线路");
    expect(lookupUrbanBusFare(query).quote?.amount).toBe(1);
    expect(lookupUrbanBusFare(query).quote?.evidence[0].amount).toBe(1);
    expect(urbanBusFareCoverage[0].lines).toEqual(["B656线", "高峰专线84号"]);
    expect(first.reason).toContain("全国");
    expect(first.reason).toContain("分段");
    expect(first.quote?.evidence[0].validThroughBasis).toBe("snapshot-cutoff-not-official-expiry");
  });
});
