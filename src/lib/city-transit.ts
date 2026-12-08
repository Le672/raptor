import type { Station } from "./rail-tickets";
import type { RailAnchor, UrbanNetwork, UrbanRoute, UrbanStop } from "./urban-rail-types";
import { metres, UrbanRailPlanner } from "./urban-rail";
import { railApiUrl } from "./rail-api";

export type CityTransitMode = "auto" | "metro" | "bus";
export type CityTransitResult = { route: UrbanRoute | null; reason: string; checkedAt?: string };
const busRequests = new Map<string, Promise<CityTransitResult>>();
const busResults = new Map<string, { at: number; value: CityTransitResult }>();
type CoordinateIndex = Record<string, { name: string; coordinate: number[] }>;
type OsmElement = { type: string; id: number; lat?: number; lon?: number; tags?: Record<string, string>; members?: { type: string; ref: number; role: string }[] };
const normalized = (name: string) => name.replace(/\s/g, "").replace(/站$/, "");
const validPoint = (point: { lat: number; lon: number }) => Number.isFinite(point.lat) && Number.isFinite(point.lon) && Math.abs(point.lat) <= 90 && Math.abs(point.lon) <= 180;

export function resolveCityPoint(station: Station, anchors: RailAnchor[], coordinates: CoordinateIndex): { lat: number; lon: number } | null {
  const entry = Object.prototype.hasOwnProperty.call(coordinates, station.code) ? coordinates[station.code] : undefined;
  if (entry && [station.name, station.officialName].some(name => name && normalized(name) === normalized(entry.name)) && entry.coordinate.length === 2) {
    const point = { lon: entry.coordinate[0], lat: entry.coordinate[1] };
    if (validPoint(point)) return point;
  }
  const coded = anchors.filter(anchor => anchor.code === station.code);
  const matches = coded.length ? coded : anchors.filter(anchor => normalized(anchor.name) === normalized(station.officialName || station.name));
  if (!matches.length || matches.some(anchor => !validPoint(anchor) || metres(anchor, matches[0]) > 2000)) return null;
  return { lat: matches[0].lat, lon: matches[0].lon };
}

export async function cityCoordinateSources() {
  const [urban, railway] = await Promise.all([import("../data/urban-rail-network.json"), import("../data/rail-station-coordinates.json")]);
  return { anchors: urban.default.anchors as RailAnchor[], coordinates: railway.default.stations as CoordinateIndex };
}

export function busNetwork(payload: unknown, anchors: RailAnchor[], city: string): UrbanNetwork {
  const raw = payload as { elements?: OsmElement[]; remark?: string };
  if (!raw || raw.remark || !Array.isArray(raw.elements) || raw.elements.length > 30000) throw new Error("公交数据不完整或超出查询上限");
  const nodes = new Map(raw.elements.filter(element => element.type === "node").map(element => [element.id, element]));
  const stops = new Map<string, UrbanStop>();
  const lines: UrbanNetwork["lines"] = [];
  let excluded = 0;
  for (const relation of raw.elements.filter(element => element.type === "relation")) {
    const tags = relation.tags || {}, members = relation.members || [];
    if (tags.type !== "route" || tags.route !== "bus") continue;
    const stopMembers = members.filter(member => /^(stop|platform)(_|$)/.test(member.role));
    if (tags["public_transport:version"] !== "2" || members.length > 2000 || stopMembers.some(member => member.type !== "node" || !["stop", "platform"].includes(member.role))) { excluded++; continue; }
    const positions = stopMembers.filter(member => member.role === "stop");
    const selected = positions.length ? positions : stopMembers;
    const sequence: UrbanStop[] = [];
    let broken = selected.length < 2 || selected.length > 400;
    for (const member of selected) {
      const node = nodes.get(member.ref), name = node?.tags?.["name:zh"] || node?.tags?.name;
      if (!node || !name || !validPoint({ lat: node.lat!, lon: node.lon! })) { broken = true; break; }
      const stop: UrbanStop = { id: `bus:${node.id}`, name, lat: node.lat!, lon: node.lon!, area: city };
      const previous = sequence.at(-1);
      if (previous?.id === stop.id) continue;
      if (previous && metres(previous, stop) > 5000) { broken = true; break; }
      sequence.push(stop);
    }
    if (broken || sequence.length < 2) { excluded++; continue; }
    if (lines.length >= 400) throw new Error("公交线路数量超出查询上限");
    for (const stop of sequence) stops.set(stop.id, stop);
    lines.push({ id: `osm-bus:${relation.id}`, name: `${tags.ref || tags.name || `OSM ${relation.id}`}（${tags.to || sequence.at(-1)!.name}方向）`, mode: "bus", stops: sequence.map(stop => stop.id), bidirectional: false, operator: tags.operator });
  }
  const now = new Date().toISOString();
  return { schema: 1, updatedAt: now, sourceDate: now, source: "OpenStreetMap", stops: [...stops.values()], lines, anchors, excluded };
}

export function cityMapUrl(from: Station, to: Station) {
  const precise = (station: Station) => `${station.city || ""} ${station.officialName || station.name}`.trim();
  const query = new URLSearchParams({ origin: precise(from), destination: precise(to), region: from.city || to.city || "", mode: "transit", output: "html", src: "yukino.rail" });
  return `https://api.map.baidu.com/direction?${query}`;
}

export function transferFeasibility(minutes: number, availableMinutes: number | undefined, railwayReserve = 20) {
  return availableMinutes == null || !Number.isFinite(availableMinutes) ? null : minutes + Math.max(0, railwayReserve) <= availableMinutes;
}

export async function planCityTransfer(from: Station, to: Station, metro: UrbanRailPlanner | null, mode: CityTransitMode = "auto", signal?: AbortSignal): Promise<CityTransitResult> {
  signal?.throwIfAborted();
  if (mode !== "bus") {
    const route = metro?.route(from, to, signal);
    if (route) return { route, reason: "" };
    if (mode === "metro") return { route: null, reason: "开放轨道网络未找到可核实接驳，不代表当地没有地铁。" };
  }
  const query = new URLSearchParams({ from: from.code, fromName: from.officialName || from.name, to: to.code, toName: to.officialName || to.name, city: from.city || to.city || "" });
  const endpoint = railApiUrl(query).replace("/api/rail?", "/api/city-transit?");
  const cached = busResults.get(endpoint);
  if (cached && Date.now() - cached.at < 5 * 60000) return cached.value;
  let request = busRequests.get(endpoint);
  if (!request) {
    request = (async () => {
      const response = await fetch(endpoint, { signal: AbortSignal.timeout(25000), headers: { Accept: "application/json" } });
      const value = await response.json() as CityTransitResult & { error?: string };
      if (!response.ok || value.error) throw new Error(value.error || "公交查询暂不可用");
      if (value.route && (!Array.isArray(value.route.rides) || !value.route.rides.length || !Number.isFinite(value.route.minutes) || value.route.rides.some(ride => ride.mode !== "bus" || ride.stops.length < 2))) throw new Error("公交站序资料不完整");
      const result = { route: value.route || null, reason: value.reason || "开放数据未找到可核实公交站序，不代表没有公交。", checkedAt: value.checkedAt };
      if (result.route) {
        if (busResults.size >= 100) busResults.delete(busResults.keys().next().value!);
        busResults.set(endpoint, { at: Date.now(), value: result });
      }
      return result;
    })();
    busRequests.set(endpoint, request);
  }
  try { const result = await request; signal?.throwIfAborted(); return result; }
  finally { if (busRequests.get(endpoint) === request) busRequests.delete(endpoint); }
}
