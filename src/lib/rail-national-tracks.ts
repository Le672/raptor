import mapVersion from "../data/rail-map-version.json";
import { wgs84togcj02 } from "coordtransform";
import { HIDDEN_TRACK_CLASS, loadClassifiedRailGeometry, loadRailDisplayTiles } from "./rail-network";
import type { RailDisplayTile, RailwayNetworkManifest } from "./rail-network";
import type { Coordinate } from "./train-position";

const root = `/rail-network/${mapVersion.version}`;
const classifiedRoot = root + "/" + ((mapVersion as { lineSpeedFolder?: string }).lineSpeedFolder ?? "national-source-speed-v2");
const legacyRoot = root + "/national-overview-v1";
const displayScope = (mapVersion as { displayScope?: string }).displayScope;
export type MapBounds = [west: number, south: number, east: number, north: number];
type OverviewIndex = { root: string; version: string; tiles: string[] } & (
  { geometry: RailwayNetworkManifest["geometry"]; trackTypes: string } |
  { detail: RailDisplayTile[] }
);
type RasterIndex = { root: string; version: string; tiles: string[]; classified: boolean };
let rasterRequest: Promise<RasterIndex> | undefined;
let legacyRasterRequest: Promise<RasterIndex> | undefined;

async function fetchRasterIndex(path: string, classified: boolean): Promise<RasterIndex> {
  const response = await fetch(path + "/raster.json", { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error("铁路总览索引暂不可用");
  const index = await response.json();
  if (index.version !== mapVersion.version || (classified && (index.basis !== "whole-line-source-speed-v2" || displayScope && index.displayScope !== displayScope)) ||
      !Array.isArray(index.tiles) || !index.tiles.length ||
      !index.tiles.every((key: unknown) => typeof key === "string" && /^\d+-\d+-\d+$/.test(key))) {
    throw new Error("铁路总览索引格式异常");
  }
  return { root: path, version: index.version, tiles: index.tiles, classified };
}

// Do not make the first overview wait for the detailed geometry/track types.
export function loadNationalRasterIndex(operationalOnly = false) {
  rasterRequest ??= fetchRasterIndex(classifiedRoot, true).catch(error => { rasterRequest = undefined; throw error; });
  // Both public railway-only views forbid unfiltered legacy fallback.
  if (operationalOnly || displayScope) return rasterRequest;
  return rasterRequest.catch(() => {
    legacyRasterRequest ??= fetchRasterIndex(legacyRoot, false).catch(error => { legacyRasterRequest = undefined; throw error; });
    return legacyRasterRequest;
  });
}

let classifiedIndexRequest: Promise<OverviewIndex> | undefined;
let neutralIndexRequest: Promise<OverviewIndex> | undefined;
async function fetchOverviewIndex(path: string, classified: boolean): Promise<OverviewIndex> {
  const url = typeof window === "undefined" && globalThis.location?.origin
    ? new URL(path + "/index.json", globalThis.location.origin).href : path + "/index.json";
  const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error("铁路瓦片索引暂不可用");
  const index = await response.json();
  if (index.version !== mapVersion.version || !Array.isArray(index.tiles)) throw new Error("铁路瓦片索引格式异常");
  if (classified) {
    if (index.basis !== "whole-line-source-speed-v2" || displayScope && index.displayScope !== displayScope || !Array.isArray(index.geometry) || typeof index.trackTypes !== "string" || !/^[0-9a-bf]+$/.test(index.trackTypes) ||
        index.geometry.reduce((size: number, part: { first: number; count: number; bounds: number[] }) =>
          part.first === size && Number.isSafeInteger(part.count) && part.count > 0 && part.bounds?.length === 4
            ? size + part.count : NaN, 0) !== index.trackTypes.length) {
      throw new Error("分类铁路瓦片索引格式异常");
    }
    return { root: path, version: index.version, tiles: index.tiles, geometry: index.geometry, trackTypes: index.trackTypes };
  }
  if (!Array.isArray(index.detail)) throw new Error("铁路瓦片索引格式异常");
  return { root: path, version: index.version, tiles: index.tiles, detail: index.detail };
}
export function loadNationalOverviewIndex(classifiedOnly = false) {
  classifiedIndexRequest ??= fetchOverviewIndex(classifiedRoot, true).catch(error => {
    classifiedIndexRequest = undefined;
    throw error;
  });
  if (classifiedOnly || displayScope) return classifiedIndexRequest;

  // Do not cache a legacy fallback as the classified index. A failed fetch
  // during an active deployment shouldn't downgrade the rest of the session.
  return classifiedIndexRequest.catch(() => {
    neutralIndexRequest ??= fetchOverviewIndex(legacyRoot, false).catch(error => {
      neutralIndexRequest = undefined;
      throw error;
    });
    return neutralIndexRequest;
  });
}

export const containsBounds = (outer: MapBounds, inner: MapBounds) =>
  outer[0] <= inner[0] && outer[1] <= inner[1] && outer[2] >= inner[2] && outer[3] >= inner[3];

function overlaps(a: number[], b: MapBounds) {
  return a[0] <= b[2] && a[1] <= b[3] && a[2] >= b[0] && a[3] >= b[1];
}

const extents = new WeakMap<Coordinate[], MapBounds>();
function lineExtent(line: Coordinate[]) {
  let bounds = extents.get(line);
  if (bounds) return bounds;
  bounds = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of line) {
    bounds[0] = Math.min(bounds[0], x); bounds[1] = Math.min(bounds[1], y);
    bounds[2] = Math.max(bounds[2], x); bounds[3] = Math.max(bounds[3], y);
  }
  extents.set(line, bounds);
  return bounds;
}

export function clipRegionalTracks(lines: Coordinate[][], bounds: MapBounds, trackTypes: readonly number[] = []) {
  const points: number[] = [], ends: number[] = [], types: number[] = [];
  const [west, south, east, north] = bounds;
  const append = ([lon, lat]: Coordinate) => {
    const [x, y] = wgs84togcj02(lon, lat);
    points.push(y, x);
  };
  for (const [index, line] of lines.entries()) {
    const type = trackTypes[index] ?? 0;
    if (type === HIDDEN_TRACK_CLASS || line.length < 2 || !overlaps(lineExtent(line), bounds)) continue;
    let connected = false;
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i];
      if (Math.min(a[0], b[0]) <= east && Math.max(a[0], b[0]) >= west
        && Math.min(a[1], b[1]) <= north && Math.max(a[1], b[1]) >= south) {
        if (!connected) append(a);
        append(b);
        connected = true;
      } else if (connected) {
        ends.push(points.length);
        types.push(type);
        connected = false;
      }
    }
    if (connected) { ends.push(points.length); types.push(type); }
  }
  return { points: new Float64Array(points), ends: new Uint32Array(ends), types: new Uint8Array(types) };
}

export async function preloadRegionalTracks(bounds: MapBounds) {
  const index = await loadNationalOverviewIndex(true);
  if (!("geometry" in index)) return;
  // Warm only the view, never download the national graph speculatively.
  const centerX = (bounds[0] + bounds[2]) / 2, centerY = (bounds[1] + bounds[3]) / 2;
  const gap = ([w, s, e, n]: number[]) => Math.hypot(Math.max(w - centerX, 0, centerX - e), Math.max(s - centerY, 0, centerY - n));
  const parts = index.geometry.filter(tile => overlaps(tile.bounds, bounds))
    .sort((a,b) => gap(a.bounds) - gap(b.bounds)).slice(0, 8);
  let bytes = 0;
  const bounded = parts.filter(part => {
    if (bytes + part.bytes > 1536 * 1024) return false;
    bytes += part.bytes;
    return true;
  });
  // Shares the Worker's existing in-flight requests and versioned asset cache.
  await loadClassifiedRailGeometry(bounded, index.version, index.trackTypes);
}

export async function regionalTracks(bounds: MapBounds, classifiedOnly = false) {
  const index = await loadNationalOverviewIndex(classifiedOnly);
  if ("geometry" in index) {
    const { lines, types } = await loadClassifiedRailGeometry(
      index.geometry.filter(tile => overlaps(tile.bounds, bounds)), index.version, index.trackTypes);
    return { ...clipRegionalTracks(lines, bounds, types), classified: true };
  }
  const lines = await loadRailDisplayTiles(index.detail.filter(tile => overlaps(tile.bounds, bounds)), index.version, 8);
  return { ...clipRegionalTracks(lines, bounds), classified: false };
}
