// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { useBureauChecks } from "../hooks/useBureauChecks";
import { getOfficialEquipment } from "../lib/rail-equipment";
import { bureauKey } from "../lib/rail-bureau";

vi.mock("../lib/rail-equipment", () => ({ getOfficialEquipment: vi.fn() }));
const rows = Array.from({ length: 8 }, (_, i) => ({date:"2026-12-12", trainNo:"24000000G"+i, code:"G"+(i+1)}));
const lookup = vi.mocked(getOfficialEquipment);
const tick = (ms=5000) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); lookup.mockReset(); });

it("starts without clicks, prioritizes the page, skips known trains and refreshes after four", async () => {
  vi.useFakeTimers();
  const refresh = vi.fn(async () => true);
  lookup.mockResolvedValue({operator:"上海局"} as Awaited<ReturnType<typeof getOfficialEquipment>>);
  const {result,rerender,unmount} = renderHook((ready:boolean) =>
    useBureauChecks(rows, new Map([[bureauKey(rows[0]),"上海局"]]), ready, refresh, [rows[5]]),
    {initialProps:false});
  await tick();
  expect(lookup).not.toHaveBeenCalled();
  rerender(true);
  await tick(15000);
  expect(lookup.mock.calls.map(([code]) => code)).toEqual(["G6","G2","G3","G4"]);
  expect(refresh).toHaveBeenCalledTimes(1);
  act(() => result.current.toggle());
  await tick(30000);
  expect(lookup).toHaveBeenCalledTimes(4);
  act(() => result.current.toggle());
  await tick(0);
  expect(lookup).toHaveBeenLastCalledWith("G5","2026-12-12");
  unmount();
  await tick(15000);
  expect(lookup).toHaveBeenCalledTimes(5);
});

it("waits for visibility, never overlaps requests and backs off after failure", async () => {
  vi.useFakeTimers();
  const hidden = vi.spyOn(document,"hidden","get").mockReturnValue(true);
  const refresh = vi.fn(async () => true);
  let finish!: () => void;
  lookup.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(null); })).mockResolvedValue(null);
  renderHook(() => useBureauChecks(rows, new Map(), true, refresh, []));
  await tick();
  expect(lookup).not.toHaveBeenCalled();
  hidden.mockReturnValue(false);
  await tick(20000);
  expect(lookup).toHaveBeenCalledTimes(1);
  await act(async () => finish());
  await tick(55000);
  expect(lookup).toHaveBeenCalledTimes(1);
  await tick();
  expect(lookup).toHaveBeenLastCalledWith("G2","2026-12-12");
});
