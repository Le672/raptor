import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Train } from "../lib/rail-tickets";
import type { Fare } from "../lib/rail-fares";

vi.mock("../lib/rail-equipment", () => ({ equipmentFields: vi.fn(), loadTrainEquipment: vi.fn(() => new Promise(() => {})) }));
const date = "2026-12-08";
const train: Train = { code: "G101", trainNo: "TRAIN101", date, originDate: "2026-12-07", from: "广州南", to: "长沙南", fromCode: "IZQ", toCode: "CWQ",
  departure: "09:00", arrival: "12:00", duration: "03:00", saleStatus: "Y", trainsetModel: null,
  seats: [{ label: "二等座", value: "有", available: true, price: 320.5 }, { label: "一等座", value: "无", available: false }] };
const payload = (prices: Record<string, Fare> = { "一等座": { price: 510 } }) => ({ source: "12306", train: train.code, date, fromCode: "IZQ", toCode: "CWQ", prices });
beforeEach(() => { vi.resetModules(); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("fare-only train enrichment", () => {
  it("fills partial fares without starting or waiting for equipment", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json(payload()));
    vi.stubGlobal("fetch", fetchMock);
    const { enrichTrainFares } = await import("../lib/rail-enrichment");
    const result = await enrichTrainFares(train, "2026-12-09");
    expect(result.fareStatus).toBe("available");
    expect(result.seats.map(seat => seat.price)).toEqual([320.5, 510]);
    expect(train.seats[1].price).toBeUndefined();
    const params = new URL(String(fetchMock.mock.calls[0][0]), "https://cr.yukino.bond").searchParams;
    expect(Object.fromEntries(params)).toEqual({ mode: "fare", date, train: "G101", from: "IZQ", to: "CWQ" });
    const { loadTrainEquipment } = await import("../lib/rail-equipment");
    expect(loadTrainEquipment).not.toHaveBeenCalled();
  });
  it("retries transient failures using the common gateway request", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({ error: "busy" }, { status: 503 })).mockResolvedValueOnce(Response.json(payload()));
    vi.stubGlobal("fetch", fetchMock);
    const { enrichTrainFares } = await import("../lib/rail-enrichment");
    const result = enrichTrainFares(train, date);
    await vi.runAllTimersAsync();
    expect((await result).fareStatus).toBe("available");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: "POST", cache: "no-store" });
  });
  it.each([ { fromCode: "IOQ" }, { toCode: "IOQ" }, { date: "2026-12-07" }, { train: "G102" } ])("rejects mismatched fare identity %j", async mismatch => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ ...payload(), ...mismatch })));
    const { enrichTrainFares } = await import("../lib/rail-enrichment");
    const result = await enrichTrainFares(train, date);
    expect(result.fareStatus).toBe("error");
    expect(result.seats).toEqual(train.seats);
  });
  it("does not mark partial prices complete or cache incomplete responses", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json(payload({ "二等座": { price: 320.5 } }))).mockResolvedValueOnce(Response.json(payload()));
    vi.stubGlobal("fetch", fetchMock);
    const { enrichTrainFares } = await import("../lib/rail-enrichment");
    expect((await enrichTrainFares(train, date)).fareStatus).toBe("error");
    expect((await enrichTrainFares(train, date)).fareStatus).toBe("available");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("returns unresolved prices on cancellation without poisoning later fare requests", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({ error: "busy" }, { status: 503 })).mockResolvedValueOnce(Response.json(payload()));
    vi.stubGlobal("fetch", fetchMock);
    const { enrichTrainFares } = await import("../lib/rail-enrichment");
    const controller = new AbortController();
    const cancelled = enrichTrainFares(train, date, controller.signal);
    await vi.advanceTimersByTimeAsync(1);
    controller.abort();
    expect(await cancelled).toMatchObject({ seats: train.seats, fareStatus: "missing" });
    expect((await enrichTrainFares(train, date)).fareStatus).toBe("available");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("reuses complete fares but isolates dates and route segments", async () => {
    const fetchMock = vi.fn().mockImplementation(async (input: string) => {
      const params = new URL(input, "https://cr.yukino.bond").searchParams;
      return Response.json({ ...payload(), date: params.get("date"), fromCode: params.get("from") });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { enrichTrainFares } = await import("../lib/rail-enrichment");
    await enrichTrainFares(train, date);
    await enrichTrainFares(train, date);
    await enrichTrainFares({ ...train, fromCode: "IOQ" }, date);
    await enrichTrainFares({ ...train, date: "2026-12-09" }, date);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it("shares fare work between independent price and equipment queues under the same cancellation signal", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json(payload()));
    vi.stubGlobal("fetch", fetchMock);
    const { enrichTrainFares } = await import("../lib/rail-enrichment");
    const controller = new AbortController();
    const values = await Promise.all([enrichTrainFares(train, date, controller.signal), enrichTrainFares(train, date, controller.signal)]);
    expect(values.every(value => value.fareStatus === "available")).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("skips requests when prices are complete or the caller already aborted", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { enrichTrainFares } = await import("../lib/rail-enrichment");
    const complete = { ...train, seats: [train.seats[0]] };
    expect((await enrichTrainFares(complete, date)).fareStatus).toBe("available");
    const controller = new AbortController(); controller.abort();
    expect((await enrichTrainFares(complete, date, controller.signal)).fareStatus).toBe("available");
    expect((await enrichTrainFares(train, date, controller.signal)).fareStatus).toBe("missing");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it.each([0, -1, NaN])("does not treat invalid fare %s as resolved", async price => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(payload({ "一等座": { price } }))));
    const { enrichTrainFares } = await import("../lib/rail-enrichment");
    const result = await enrichTrainFares(train, date);
    expect(result.fareStatus).toBe("error");
    expect(result.seats[1].price).toBeUndefined();
  });
  it("keeps the existing details interface for callers with known equipment", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(payload())));
    const { enrichTrainDetails } = await import("../lib/rail-enrichment");
    const result = await enrichTrainDetails({ ...train, trainsetModel: "CR400AF", trainsetSource: "12306" }, date);
    expect(result).toMatchObject({ trainsetModel: "CR400AF", fareStatus: "available" });
    expect(result.seats[1].price).toBe(510);
  });
  it("retains quiet list cancellation", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ error: "busy" }, { status: 503 })));
    const { enrichTrainList } = await import("../lib/rail-enrichment");
    const controller = new AbortController(), onBatch = vi.fn();
    const result = enrichTrainList([{ ...train, trainsetModel: "CR400AF" }], date, onBatch, controller.signal);
    await vi.advanceTimersByTimeAsync(1);
    controller.abort();
    await expect(result).resolves.toBeUndefined();
    expect(onBatch).not.toHaveBeenCalled();
  });
});
