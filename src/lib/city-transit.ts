import { useAuthStore } from "@/hooks/useAuthStore";
import type { Station } from "./rail-tickets";
import type { RailAnchor, UrbanNetwork, UrbanRoute, UrbanStop } from "./urban-rail-types";
import { metres, UrbanRailPlanner } from "./urban-rail";
import { railApiUrl, readRailResponse } from "./rail-api";
import { catalogueOnlyStationIdentityCoordinate } from "./rail-station-identity";

export type CityTransitMode = "auto" | "metro" | "bus";
export type CityTransitResult = { route: UrbanRoute | null; reason: string; checkedAt?: string };
type BusRequest = { promise: Promise<CityTransitResult>; subscribers: Set<{ signal?: AbortSignal }> };
const busRequests = new Map<string, BusRequest>();
let busQueue: Promise<unknown> = Promise.resolve();
let nextBusStart = 0;

function queueBusRequest<T>(run: () => Promise<T>): Promise<T> {
  const enqueuedAt = Date.now();
  const job = busQueue.then(async () => {
    const delay = nextBusStart - Date.now();
    if (delay > 0) await new Promise<void>(resolve => setTimeout(resolve, Math.min(delay, 1100)));
    if (Date.now() - enqueuedAt > 45000) throw new Error("公交查询繁忙，请打开地图核实");
    const result = run();
    nextBusStart = Date.now() + 1050;
    return result;
  });
  busQueue = job.catch(() => undefined);
  return job;
}
const busResults = new Map<string, { at: number; value: CityTransitResult }>();
type CoordinateIndex = Record<string, { name: string; coordinate: number[] }>;
type OsmElement = { type: string; id: number; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string>; members?: { type: string; ref: number; role: string }[] };
const normalized = (name: string) => name.replace(/\s/g, "").replace(/站$/, "");
const validPoint = (point: { lat: number; lon: number }) => Number.isFinite(point.lat) && Number.isFinite(point.lon) && Math.abs(point.lat) <= 90 && Math.abs(point.lon) <= 180;

export function resolveCityPoint(station: Station, anchors: RailAnchor[], coordinates: CoordinateIndex): { lat: number; lon: number } | null {
  const verified=catalogueOnlyStationIdentityCoordinate(station.code,normalized(station.officialName||station.name));
  if(verified!==undefined)return verified?{lon:verified[0],lat:verified[1]}:null;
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
  const { loadUrbanRailNetwork } = await import("./urban-rail-loader");
  const [urban, railway] = await Promise.all([loadUrbanRailNetwork(), import("../data/rail-station-coordinates.json")]);
  return { anchors: urban.anchors as RailAnchor[], coordinates: railway.default.stations as CoordinateIndex };
}

export function busNetwork(payload: unknown, anchors: RailAnchor[], city: string): UrbanNetwork {
  const raw = payload as { elements?: OsmElement[]; remark?: string };
  if (!raw || raw.remark || !Array.isArray(raw.elements) || raw.elements.length > 30000) throw new Error("公交数据不完整或超出查询上限");
  const entities = new Map(raw.elements.filter(element => element.type === "node" || element.type === "way").map(element => [`${element.type}:${element.id}`, element]));
  const stops = new Map<string, UrbanStop>();
  const lines: UrbanNetwork["lines"] = [];
  let excluded = 0;
  for (const relation of raw.elements.filter(element => element.type === "relation")) {
    const tags = relation.tags || {}, members = relation.members || [];
    if (tags.type !== "route" || tags.route !== "bus") continue;
    const stopMembers = members.filter(member => /^(stop|platform)(_|$)/.test(member.role));
    if (tags["public_transport:version"] !== "2" || members.length > 2000 || stopMembers.some(member => !["stop", "platform"].includes(member.role) || (member.role === "stop" ? member.type !== "node" : !["node", "way"].includes(member.type)))) { excluded++; continue; }
    const positions = stopMembers.filter(member => member.role === "stop");
    const platforms = stopMembers.filter(member => member.role === "platform");
    const pointOf = (member: (typeof members)[number]) => {
      const entity = entities.get(`${member.type}:${member.ref}`);
      const point = entity?.type === "way" ? entity.center : { lat: entity?.lat ?? NaN, lon: entity?.lon ?? NaN };
      if (!point || !validPoint(point)) return null;
      return { ...point, name: entity?.tags?.["name:zh"] || entity?.tags?.name };
    };
    // PTv2 can pair an unnamed stop-position node with a named platform area.
    // Only borrow names when the full list pairs by order and physical proximity.
    const paired = positions.length > 0 && positions.length === platforms.length && positions.every((position, index) => {
      const a = pointOf(position), b = pointOf(platforms[index]);
      return !!a && !!b && metres(a, b) <= 160;
    });
    const selected = positions.length ? positions : platforms;
    const sequence: UrbanStop[] = [];
    let broken = selected.length < 2 || selected.length > 400;
    for (const [index, member] of selected.entries()) {
      const point = pointOf(member), name = point?.name || (paired ? pointOf(platforms[index])?.name : undefined);
      if (!point || !name) { broken = true; break; }
      const stop: UrbanStop = { id: member.type === "node" ? `bus:${member.ref}` : `bus:way:${member.ref}`, name, lat: point.lat, lon: point.lon, area: city };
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
    const subscribers: BusRequest["subscribers"] = new Set();
    const promise = queueBusRequest(async () => {
      if (![...subscribers].some(subscriber => !subscriber.signal?.aborted)) throw new DOMException("公交查询不再需要", "AbortError");
      const token = useAuthStore.getState().token;
      const response = await fetch(endpoint, { signal: AbortSignal.timeout(25000), cache: "no-store", headers: { Accept: "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
      let value: CityTransitResult;
      try { value = await readRailResponse<CityTransitResult>(response); }
      catch (error) {
        if (error instanceof Error && error.message.includes("铁路查询")) throw new Error(`公交资料暂不可用（HTTP ${response.status}）`);
        throw error;
      }
      if (value.route && (!Array.isArray(value.route.rides) || !value.route.rides.length || !Number.isFinite(value.route.minutes) || value.route.rides.some(ride => ride.mode !== "bus" || ride.stops.length < 2))) throw new Error("公交站序资料不完整");
      const result = { route: value.route || null, reason: value.reason || "开放数据未找到可核实公交站序，不代表没有公交。", checkedAt: value.checkedAt };
      if (result.route) {
        if (busResults.size >= 100) busResults.delete(busResults.keys().next().value!);
        busResults.set(endpoint, { at: Date.now(), value: result });
      }
      return result;
    });
    request = { promise, subscribers };
    const created = request;
    void promise.finally(() => {
      if (busRequests.get(endpoint) === created) busRequests.delete(endpoint);
    }).catch(() => undefined);
    busRequests.set(endpoint, request);
  }
  const subscriber = { signal };
  request.subscribers.add(subscriber);
  try { const result = await request.promise; signal?.throwIfAborted(); return result; }
  finally { request.subscribers.delete(subscriber); }
}
