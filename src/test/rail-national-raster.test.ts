import mapVersion from "../data/rail-map-version.json";
import { afterEach, expect, it, vi } from "vitest";
import { loadNationalRasterIndex } from "../lib/rail-national-tracks";

afterEach(() => vi.unstubAllGlobals());

it("loads only the compact same-site index before drawing the overview", async () => {
  const fetch = vi.fn(async (_url: string) => new Response(JSON.stringify({ version: mapVersion.version, tiles: ["4-12-6"], basis: "whole-line-source-speed-v2" })));
  vi.stubGlobal("fetch", fetch);
  const index = await loadNationalRasterIndex();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[0]?.[0]).toMatch(/^\/rail-network\/[^/]+\/national-source-speed-v2(?:-[a-f0-9]{16})?\/raster\.json$/);
  expect(index).toMatchObject({ tiles: ["4-12-6"], classified: true });
});
