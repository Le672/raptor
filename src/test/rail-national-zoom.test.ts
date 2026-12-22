import { describe, expect, it, vi } from "vitest";
import mapVersion from "../data/rail-map-version.json";

const version = mapVersion.version;
const folder = (mapVersion as { lineSpeedFolder?: string }).lineSpeedFolder ?? "national-source-speed-v2";
const prefix = "/rail-network/" + version;
const bounds: [number, number, number, number] = [109.95, 29.9, 110.1, 30.1];
const lines = [[[110,30], [110.01,30]], [[110,30.001], [110.01,30.001]]];
const payload = JSON.stringify({ schema: 1, version, first: 0, lines });
const file = version + "/geometry-fixture.json";
const sha = "fixture";
const bytes = new TextEncoder().encode(payload).length;

describe("national railway zoom handoff", () => {
  it("does not turn the overview gray when the classified detail index temporarily fails", async () => {
    vi.resetModules();
    vi.stubGlobal("crypto", {});
    let failures = 1;
    const fetch = vi.fn(async (url: string) => {
      if (url === "/rail-network/" + file) return new Response(payload);
      if (url === prefix + "/" + folder + "/raster.json") return Response.json({
        version, tiles: ["9-412-211"], basis: "whole-line-source-speed-v2",
      });
      if (url === prefix + "/" + folder + "/index.json") {
        if (failures > 0) { failures--; return new Response("", { status: 503 }); }
        return Response.json({ version, geometry: [{ file, first: 0, count: 2, bytes, sha256: sha, bounds }],
          tiles: ["9-412-211"], trackTypes: "08", basis: "whole-line-source-speed-v2" });
      }
      if (url === prefix + "/national-overview-v1/index.json") return Response.json({
        version, tiles: [], detail: [{ file, bytes, sha256: sha, bounds }],
      });
      throw Error("Unexpected URL " + url);
    });
    vi.stubGlobal("fetch", fetch);
    try {
      const { loadNationalRasterIndex, regionalTracks } = await import("../lib/rail-national-tracks");
      expect((await loadNationalRasterIndex()).classified).toBe(true);
      await expect(regionalTracks(bounds, true)).rejects.toThrow();
      expect(fetch.mock.calls.some(([url]) => url.endsWith("/national-overview-v1/index.json"))).toBe(false);
      expect((await loadNationalRasterIndex()).classified).toBe(true);
      const result = await regionalTracks(bounds, true);
      expect(result.classified).toBe(true);
      expect(Array.from(result.types)).toEqual([0, 8]);
    } finally { vi.unstubAllGlobals(); }
  });
});
