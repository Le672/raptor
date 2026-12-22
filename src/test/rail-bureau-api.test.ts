import { afterEach, describe, expect, it, vi } from "vitest";
import type { PortalDatabase } from "../../functions/_utils/db";

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("official bureau provenance", () => {
  it("never reads or promotes legacy undated D1 duty rows, retaining the official snapshot", async () => {
    vi.resetModules(); vi.useFakeTimers({ toFake: ["Date"] });
    const now = Date.parse("2026-12-22T08:00:00Z"); vi.setSystemTime(now);
    const prepare = vi.fn(() => { throw new Error("Legacy data must not be read or changed"); });
    const DB = { prepare } as unknown as PortalDatabase;
    const upstream = vi.fn().mockResolvedValue(Response.json({ schema: 1, generatedAt: now-1000,
      eligible: 2, rows: [["G1", "24000000G10A", "北京局", now-2000]] }));
    vi.stubGlobal("fetch", upstream);
    const { onRequestGet } = await import("../../functions/api/rail-bureaus");
    const response = await onRequestGet({ env: { DB } });
    expect(await response.json()).toMatchObject({ rows: [], snapshot: { eligible: 2, confirmed: 1, references: [["G1", "24000000G10A", "北京局"]] } });
    expect(prepare).not.toHaveBeenCalled();
    expect(upstream).toHaveBeenCalledTimes(1);
  });
});