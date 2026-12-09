import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TripPriceBreakdown } from "../components/TripPriceBreakdown";
import { officialTripQuotes, quotedTripTotal, tripCharges, validFareAmount, tripTotalLabel } from "../lib/rail-trip-prices";
import { economicalTrips, sortTrips, timedLeg, tripFare } from "../lib/rail-transfer";
import { DEFAULT_TRAIN_FILTERS, money } from "../lib/rail-tickets";
import matrix from "../lib/urban-fares-guangzhou.json";
import { loadUrbanRail } from "../lib/urban-rail";
import type { Trip } from "../lib/rail-transfer";

const trip = { id: "sample", departureAt: 1, legs: [], connections: [], arrivalAt: 2, duration: 1,
  urbanOnly: { id: "metro", rides: [], minutes: 1, walkingMinutes: 0, transferMinutes: 0, waitingMinutes: 0, fare: null, estimated: true, operationVerified: false, note: "" }, fareQuotes: {} } as Trip;
it("requires an amount and its evidence, including for free transport", () => {
  const save = vi.fn();
  const view = render(<TripPriceBreakdown trip={trip} seat="任意席别" onQuote={save}/>);
  fireEvent.change(screen.getByLabelText("城市公共交通 票据金额"), { target: { value: "0" } });
  expect(screen.getByRole("button", { name: "采用该金额", hidden: true })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("城市公共交通 金额依据"), { target: { value: "运营方免票公告" } });
  fireEvent.click(screen.getByRole("button", { name: "采用该金额", hidden: true }));
  expect(save).toHaveBeenCalledWith("urban/1/metro", { amount: 0, kind: "entered", source: "运营方免票公告" });
  view.unmount();
});
it("never silently fills an absent fare or accepts invalid precision", () => {
  expect(quotedTripTotal(trip, "任意席别")).toBeNull();
  for (const amount of [NaN, Infinity, -1, 1.001, 1000001]) expect(validFareAmount(amount)).toBe(false);
  const known = { ...trip, fareQuotes: { "urban/1/metro": { amount: 3.25, source: "票据", kind: "entered" as const } } };
  expect(tripFare(known, "任意席别")).toBe(3.25);
  expect(tripCharges({ ...known, departureAt: 2 }, "任意席别")[0].amount).toBeNull();
  expect(money(3.25)).toBe("¥3.25");
  expect(money(10)).toBe("¥10");
});
it("keeps Hong Kong dollar fares separate instead of falsely adding them as yuan", () => {
  const priced = { ...trip, fareQuotes: { "urban/1/metro": { amount: 5, currency: "HKD" as const, source: "港铁官方", kind: "operator" as const } } };
  expect(tripFare(priced, "任意席别")).toBeNull();
  expect(tripTotalLabel(priced, "任意席别")).toBe("HK$5");
});
it("includes the actual metro ticket once and re-evaluates the direct fare ceiling", async () => {
  const date = matrix.checkedAt.slice(0, 10), planner = await loadUrbanRail();
  const south = { name: "广州南", code: "IZQ", city: "广州", pinyin: "" }, central = { name: "广州", code: "GZQ", city: "广州", pinyin: "" };
  const route = planner.route(south, central)!;
  const leg = timedLeg({ code: "G1", from: "肇庆东", to: south.name, fromCode: "FCQ", toCode: "IZQ", departure: "12:00", arrival: "13:00", duration: "01:00", trainsetModel: null, saleStatus: "Y", date, seats: [{ label: "二等座", price: 34, value: "有", available: true }] }, date)!;
  const next = { ...leg, code: "G2", trainNo: "G2", from: "广州", fromCode: "GZQ", to: "惠州北", toCode: "HUA", seats: [{ ...leg.seats[0], price: 78 }] };
  const journey: Trip = { ...trip, departureAt: leg.departureAt, arrivalAt: next.arrivalAt, urbanOnly: undefined, legs: [leg, next], connections: [{ kind: "city", from: south, to: central, minimum: 90, note: "", urban: route }] };
  const priced = { ...journey, fareQuotes: officialTripQuotes(journey, "任意席别") };
  expect(tripFare(priced, "任意席别")).toBe(118);
  expect(tripCharges(priced, "任意席别")).toHaveLength(3);
  expect(economicalTrips([priced], [{ ...leg, seats: [{ ...leg.seats[0], price: 115 }] }], "任意席别")).toEqual([]);
  expect(sortTrips([priced, { ...priced, id: "cheaper", legs: [leg, { ...next, seats: [{ ...next.seats[0], price: 70 }] }] }], { ...DEFAULT_TRAIN_FILTERS, sort: "price" }).map(item => item.id)).toEqual(["cheaper", "sample"]);
  const missing = { ...journey, legs: [{ ...leg, seats: [{ ...leg.seats[0], price: undefined }] }, next] };
  const charge = tripCharges(missing, "二等座")[0];
  const entered = { ...missing, fareQuotes: { [charge.id]: { amount: 34.25, source: "票据", kind: "entered" as const } } };
  expect(tripCharges(entered, "二等座")[0].amount).toBe(34.25);
  expect(tripCharges(entered, "一等座")[0].amount).toBeNull();
});
