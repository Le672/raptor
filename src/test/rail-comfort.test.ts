import { describe, expect, it } from "vitest";
import { trainComfort, tripComfort } from "../lib/rail-comfort";
import { DEFAULT_TRAIN_FILTERS, sortTrains } from "../lib/rail-tickets";
import type { Train } from "../lib/rail-tickets";
import { sortTrips, timedLeg } from "../lib/rail-transfer";
import type { Trip } from "../lib/rail-transfer";

const train = (code: string, model: string | null, departure = "09:00"): Train => ({
  code, from: "广州南", to: "深圳北", fromCode: "IZQ", toCode: "IOQ",
  departure, arrival: "10:00", duration: "01:00", saleStatus: "Y", seats: [], trainsetModel: model,
});
const t = (id: string, models: Array<string | null>): Trip => ({
  id, departureAt: 0, arrivalAt: 60000, duration: 1, connections: [],
  legs: models.map((model, index) => timedLeg(train(`G${index + 1}`, model), "2026-12-30")!),
});
const filters = { ...DEFAULT_TRAIN_FILTERS, sort: "comfort" as const };

describe("series-based comfort ranking", () => {
  it("groups third-generation AF-X and BF-X, not ordinary, second-generation, or early Harmony", () => {
    const x = trainComfort("CR400AF-X")!;
    expect(trainComfort(" ＣＲ４００ＢＦ－Ｘ－５０９９ ")).toEqual(x);
    expect(x.label).toBe("CR400 第三代智能动车");
    expect(x.score).toBeGreaterThan(trainComfort("CR400BF-S")!.score);
    expect(trainComfort("CR400BF-S")!.score).toBeGreaterThan(trainComfort("CR400AF-Z")!.score);
    expect(trainComfort("CR400AF-A")!.score).toBe(trainComfort("CR400BF-B")!.score);
    expect(x.score - trainComfort("CRH1A")!.score).toBeGreaterThanOrEqual(30);
    expect(trainComfort("CR400BF-UNVERIFIED")).toBeNull();
    expect(trainComfort("G100")).toBeNull();
  });

  it("orders modern series first for single trains, preserving departure order within a tier and placing unknown last", () => {
    const trains = [
      train("G11", "CRH1A", "07:00"), train("G99", null, "06:00"), train("G2", "CR400AF-X", "09:00"),
      train("G3", "CR400BF-X", "08:00"), train("G8", "CR400AF-S", "07:00"),
    ];
    expect(sortTrains(trains, filters).map(train => train.code)).toEqual(["G3", "G2", "G8", "G11", "G99"]);
    expect(sortTrains(trains, { ...filters, model: "CR400BF-X" }).map(train => train.code)).toEqual(["G3"]);
  });

  it("ranks a connection by its lowest railway series, never by its newest leg; unscored last", () => {
    const mixed = t("mixed", ["CR400AF-X", "CRH1A"]), smart = t("smart", ["CR400AF-X", "CR400BF-X"]);
    const newerThroughout = t("newer", ["CR400AF-S", "CR400BF-S"]), unknown = t("unknown", ["CR400AF-X", null]);
    const railFree = t("urban", []);
    expect(tripComfort(mixed.legs)).toEqual(trainComfort("CRH1A"));
    expect(tripComfort(unknown.legs)).toBeNull();
    expect(tripComfort(railFree.legs)).toBeNull();
    expect(sortTrips([unknown, mixed, railFree, smart, newerThroughout], filters).map(trip => trip.id))
      .toEqual(["smart", "newer", "mixed", "unknown", "urban"]);
  });
});
