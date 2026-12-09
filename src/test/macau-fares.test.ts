import { describe, expect, it } from "vitest";
import type { UrbanRide, UrbanRoute } from "../lib/urban-rail-types";
import { macauFareEvidence, quoteMacauFare } from "../../functions/_lib/macau-fares";
import { loadUrbanRail } from "../lib/urban-rail";

it("prices the actual bundled Macau route with its mixed traditional and simplified names", async () => {
  const planner = await loadUrbanRail();
  const origin = planner.stations().find(station => /妈阁|媽閣/.test(station.name))!;
  const destination = planner.stations().find(station => /澳[門门]/.test(station.city || "") && /机场|機場/.test(station.name))!;
  const planned = planner.route(origin, destination);
  expect(planned).not.toBeNull();
  expect(quoteMacauFare(planned!, "2026-12-09")).toMatchObject({ currency: "MOP", amount: 12 });
});

const date = "2026-12-09";
const taipa = ["媽閣", "海洋", "馬會", "運動場", "排角", "路氹西", "蓮花", "協和醫院", "東亞運", "路氹東", "科大", "機場", "氹仔碼頭"];
const ride = (line: string, stops: string[], extra: Partial<UrbanRide> = {}): UrbanRide => ({
  lineId: line, line, mode: "light_rail", operator: "澳門輕軌股份有限公司",
  from: stops[0], to: stops[stops.length - 1], stops, minutes: 10, ...extra,
});
const route = (...rides: UrbanRide[]): UrbanRoute => ({
  id: "macau-test", rides, minutes: 20, walkingMinutes: 0, transferMinutes: 0,
  waitingMinutes: 0, fare: null, estimated: true, operationVerified: false, note: "",
});
const main = (from: number, to: number) => ride("氹仔線", from <= to ? taipa.slice(from, to + 1) : taipa.slice(to, from + 1).reverse());
const reverse = (value: UrbanRoute) => route(...value.rides.slice().reverse().map(part => ride(part.line, part.stops.slice().reverse(), { operator: part.operator })));

describe("Macau published adult single-journey tariff, checked 2026-12-09", () => {
  it.each([
    { from: 1, to: 4, amount: 6 },
    { from: 0, to: 3, amount: 8 },
    { from: 0, to: 5, amount: 8 },
    { from: 0, to: 6, amount: 10 },
    { from: 0, to: 8, amount: 10 },
    { from: 0, to: 10, amount: 12 },
    { from: 0, to: 12, amount: 12 },
    { from: 1, to: 7, amount: 8 },
    { from: 1, to: 8, amount: 8 },
    { from: 1, to: 9, amount: 10 },
    { from: 5, to: 12, amount: 8 },
    { from: 6, to: 12, amount: 8 },
    { from: 7, to: 12, amount: 8 },
    { from: 0, to: 7, amount: 10 },
  ])("charges $amount MOP on Taipa $from → $to and reverse", ({ from, to, amount }) => {
    for (const itinerary of [route(main(from, to)), route(main(to, from))]) {
      expect(quoteMacauFare(itinerary, date)).toMatchObject({ amount, currency: "MOP", url: "https://www.mlm.com.mo/tc/general_ticket.html" });
    }
  });

  it.each([
    { to: 4, amount: 8 },
    { to: 3, amount: 8 },
    { to: 1, amount: 10 },
    { to: 0, amount: 10 },
    { to: 12, amount: 8 },
  ])("counts Union Hospital for Seac Pai Van endpoints, not a second ticket: $to", ({ to, amount }) => {
    const itinerary = route(ride("石排灣線", ["石排灣", "協和醫院"]), main(7, to));
    expect(quoteMacauFare(itinerary, date)?.amount).toBe(amount);
    expect(quoteMacauFare(reverse(itinerary), date)?.amount).toBe(amount);
  });

  it.each([
    { to: 4, amount: 8 },
    { to: 2, amount: 8 },
    { to: 1, amount: 10 },
    { to: 0, amount: 10 },
    { to: 7, amount: 6 },
    { to: 11, amount: 8 },
    { to: 12, amount: 10 },
  ])("includes only the Macau LRT Hengqin segment and its extra sea count: $to", ({ to, amount }) => {
    const itinerary = route(ride("橫琴線", ["橫琴", "蓮花"]), main(6, to));
    expect(quoteMacauFare(itinerary, date)?.amount).toBe(amount);
    expect(quoteMacauFare(reverse(itinerary), date)?.amount).toBe(amount);
  });

  it("charges 6 for either single spur and 8 for the two-spur journey", () => {
    const hospital = route(ride("石排灣線", ["石排灣", "協和醫院"]));
    const hengqin = route(ride("橫琴線", ["蓮花", "橫琴"]));
    const both = route(ride("石排灣線", ["石排灣", "協和醫院"]), main(7, 6), ride("橫琴線", ["蓮花", "橫琴"]));
    for (const itinerary of [hospital, hengqin, reverse(hospital), reverse(hengqin)]) expect(quoteMacauFare(itinerary, date)?.amount).toBe(6);
    expect(quoteMacauFare(both, date)?.amount).toBe(8);
    expect(quoteMacauFare(reverse(both), date)?.amount).toBe(8);
  });

  it("does not charge twice for a same-line split or count a transfer twice", () => {
    expect(quoteMacauFare(route(main(0, 5), main(5, 12)), date)?.amount).toBe(12);
  });

  it("matches the actual bundled traditional line label and mixed-script station names", () => {
    const stops = ["妈阁", "海洋", "马会", "运动场", "排角", "路凼西", "莲花", "協和医院", "东亚运", "路凼东", "科大", "机场", "凼仔码头"];
    expect(quoteMacauFare(route(ride("氹仔線（媽閣 =>氹仔碼頭）", stops, { operator: "港鐵軌道營運（澳門）" })), date)?.amount).toBe(12);
    expect(quoteMacauFare(route(ride("横琴线", ["莲花站", "横琴站"], { operator: undefined })), date)?.amount).toBe(6);
  });

  it("ignores an existing estimated fare and leaves the input unchanged", () => {
    const itinerary = { ...route(main(0, 3)), fare: 999 };
    const before = JSON.stringify(itinerary);
    expect(quoteMacauFare(itinerary, date)?.amount).toBe(8);
    expect(JSON.stringify(itinerary)).toBe(before);
  });

  it.each(["2026-12-09", "2026-12-24"])("returns only a current-published-price snapshot within its window: %s", travelDate => {
    const quote = quoteMacauFare(route(main(0, 1)), travelDate);
    expect(quote?.source).toContain("澳门轻轨官方");
    expect(quote?.source).toContain("普通单程票");
    expect(quote?.source).toContain("当前公布票价");
    expect(quote?.source).toContain("2026-12-09");
    expect(macauFareEvidence.routeUrl).toBe("https://www.mlm.com.mo/tc/route.html");
    expect(macauFareEvidence.limitation).toContain("内地");
  });

  it.each(["2026-12-08", "2026-12-25", "2027-01-01", "2026-02-30", "2026-13-01", "2026-12-9", "2026-12-09T00:00:00Z", "", "not-a-date"])("rejects unverified or invalid dates: %s", travelDate => {
    expect(quoteMacauFare(route(main(0, 1)), travelDate)).toBeNull();
  });

  it.each([
    ride("東線", ["關閘", "氹仔碼頭"]),
    ride("氹仔線", ["媽閣", "未開通新站", "海洋"]),
    ride("氹仔線", ["媽閣", "機場"]),
    ride("氹仔線", ["媽閣", "海洋", "媽閣"]),
    ride("氹仔線", ["媽閣", "海洋"], { from: "排角" }),
    ride("氹仔線", ["媽閣", "海洋"], { to: "排角" }),
    ride("氹仔線", ["媽閣", "海洋"], { mode: "bus" }),
    ride("氹仔線", ["媽閣", "海洋"], { operator: "其他运营商" }),
    ride("橫琴線", ["橫琴", "珠海長隆"], { mode: "suburban" }),
    ride("橫琴線", ["橫琴", "橫琴北"]),
    ride("廣珠城際", ["橫琴", "珠海"]),
    ride("氹仔線", ["協和醫院", "石排灣"]),
    ride("石排灣線", ["協和醫院", "蓮花"]),
    ride("橫琴線", ["蓮花", "橫琴口岸"]),
    ride("氹仔線", ["媽閣", "媽閣"]),
  ].map(part => ({ part })))("rejects unknown lines, missing stops, incorrect identity and out-of-scope services: $part.line $part.stops", ({ part }) => {
    expect(quoteMacauFare(route(part), date)).toBeNull();
  });

  it("rejects disconnected transfers and repeated stations across rides", () => {
    expect(quoteMacauFare(route(main(0, 3), main(4, 6)), date)).toBeNull();
    expect(quoteMacauFare(route(main(0, 6), main(6, 3)), date)).toBeNull();
    expect(quoteMacauFare(route(ride("橫琴線", ["橫琴", "蓮花"]), main(7, 12)), date)).toBeNull();
  });

  it.each([null, {}, { rides: [] }, { rides: [null] }, { rides: [{ stops: null }] }, { rides: [{ line: null, stops: ["媽閣", "海洋"] }] }].map(value => ({ value })))("safely rejects malformed routes $value", ({ value }) => {
    expect(quoteMacauFare(value as unknown as UrbanRoute, date)).toBeNull();
  });
});
