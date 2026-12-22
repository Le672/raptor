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

it("never starts unsolicited roster queries when mounted or on a timer", async () => {
  vi.useFakeTimers();
  const refresh = vi.fn(async () => true);
  const {rerender} = renderHook((ready:boolean) => useBureauChecks(new Map(),ready,refresh),{initialProps:false});
  await tick(60000); rerender(true); await tick(60000);
  expect(lookup).not.toHaveBeenCalled();
  expect(refresh).not.toHaveBeenCalled();
});

it("performs only a selected, explicit single-train lookup and skips known identities", async () => {
  vi.useFakeTimers();
  const refresh = vi.fn(async () => true);
  lookup.mockResolvedValue({operator:"上海局"} as Awaited<ReturnType<typeof getOfficialEquipment>>);
  const {result} = renderHook(() => useBureauChecks(new Map([[bureauKey(rows[0]),"上海局"]]),true,refresh));
  await act(async()=>{expect(await result.current.checkOne(rows[0])).toBe(false);});
  expect(lookup).not.toHaveBeenCalled();
  await act(async()=>{expect(await result.current.checkOne(rows[5])).toBe(true);});
  await tick(60000);
  expect(lookup.mock.calls.map(([code])=>code)).toEqual(["G6"]);
  expect(refresh).toHaveBeenCalledTimes(1);
});

it("does not start another lookup while a selected request is pending or retry automatically after failure",async()=>{
  vi.useFakeTimers();
  const refresh=vi.fn(async()=>true);let finish!:()=>void;
  lookup.mockImplementationOnce(()=>new Promise(resolve=>{finish=()=>resolve(null);}));
  const {result}=renderHook(()=>useBureauChecks(new Map(),true,refresh));
  let pending!:Promise<boolean>;
  act(()=>{pending=result.current.checkOne(rows[1]);});
  await act(async()=>{expect(await result.current.checkOne(rows[2])).toBe(false);});
  await act(async()=>{finish();expect(await pending).toBe(false);});
  await tick(120000);
  expect(lookup).toHaveBeenCalledTimes(1);expect(result.current.delayed).toBe(true);expect(refresh).not.toHaveBeenCalled();
});
