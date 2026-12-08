import { afterEach, expect, it, vi } from "vitest";
import { DEFAULT_TRANSFER, directFare, economicalTrips, searchTransfers, sortTrips, timedLeg, tripFare } from "../lib/rail-transfer";
import type { Trip } from "../lib/rail-transfer";
import { DEFAULT_TRAIN_FILTERS } from "../lib/rail-tickets";
import type { Station, Train } from "../lib/rail-tickets";
const date = "2026-12-09";
const from: Station = { name: "甲起点", code: "EAA", pinyin: "", city: "甲" };
const arrival: Station = { name: "乙到达", code: "EAB", pinyin: "", city: "乙", cityCode: "乙" };
const departure: Station = { name: "乙继续", code: "EAC", pinyin: "", city: "乙", cityCode: "乙" };
const other: Station = { name: "乙另一站", code: "EAD", pinyin: "", city: "乙", cityCode: "乙" };
const to: Station = { name: "丙终点", code: "EAE", pinyin: "", city: "丙" };
function train(code: string, origin = from, destination = to, price: number | undefined = 100, start = "10:00", end = "11:00"): Train {
  return { code, date, originDate: date, trainNo: code, from: origin.name, to: destination.name, fromCode: origin.code, toCode: destination.code, departure: start, arrival: end, duration: "01:00", saleStatus: "Y", trainsetModel: "CR400AF", seats: [{ label: "二等座", value: "有", available: true, price }] };
}
function trip(code: string, price: number): Trip {
  const leg = timedLeg(train(code, from, to, price), date)!;
  return { id: code, legs: [leg], connections: [], departureAt: leg.departureAt, arrivalAt: leg.arrivalAt, duration: 60 };
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
it("filters more expensive transfers against available direct trains using the selected seat", () => {
  const direct = train("G9001");
  expect(directFare([direct], "二等座")).toBe(100);
  expect(economicalTrips([trip("cheap", 70), trip("equal", 100), trip("dear", 101)], [direct], "二等座").map(item => item.id)).toEqual(["cheap", "equal"]);
  expect(economicalTrips([trip("dear", 101)], [{ ...direct, seats: [{ ...direct.seats[0], available: false }] }], "二等座")).toHaveLength(1);
});
it("does not count city transport as free and prunes a railway subtotal already exceeding direct fare", () => {
  const mixed = { ...trip("mixed", 101), connections: [{ from: arrival, to: departure, kind: "city" as const, minimum: 90, note: "待核实" }] };
  expect(tripFare(mixed, "二等座")).toBeNull();
  expect(economicalTrips([mixed], [train("G9002")], "二等座")).toHaveLength(0);
});
it("makes explicit price and time sorting take precedence over transport grouping", () => {
  const railway = trip("rail", 90), mixed = { ...trip("metro", 50), duration: 30, urbanOnly: { id: "urban", rides: [], minutes: 30, walkingMinutes: 0, transferMinutes: 0, waitingMinutes: 0, fare: 50, estimated: true as const, operationVerified: false as const, note: "预估" } };
  for (const sort of ["price", "duration"] as const) expect(sortTrips([railway, mixed], { ...DEFAULT_TRAIN_FILTERS, sort }, false, true)[0].id).toBe("metro");
});
it("binds the arrival and onward departure sides of one physical interchange", async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-08T08:00:00+08:00"));
  const services = [train("G9101", from, arrival, 30), train("G9102", departure, to, 40, "15:00", "16:00"), train("G9103", other, to, 40, "15:00", "16:00")];
  vi.stubGlobal("fetch", vi.fn(async input => {
    const params = new URL(String(input), "https://cr.yukino.bond").searchParams;
    return Response.json({ source: "12306", checkedAt: new Date().toISOString(), trains: services.filter(item => item.fromCode === params.get("from") && item.toCode === params.get("to")) });
  }));
  const result = await searchTransfers({ ...DEFAULT_TRANSFER, date, from: from.name, to: to.name, via: arrival.name, viaDeparture: departure.name }, [from, arrival, departure, other, to], new AbortController().signal, vi.fn());
  expect(result.trips.length).toBeGreaterThan(0);
  expect(result.trips.every(item => item.connections[0].from.code === arrival.code && item.connections[0].to.code === departure.code)).toBe(true);
});
