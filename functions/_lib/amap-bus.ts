import type { UrbanRide, UrbanRoute } from "../../src/lib/urban-rail-types";

type Point = { lat: number; lon: number };
type Json = Record<string, unknown>;
const object = (value: unknown): Json =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Json : {};
const string = (value: unknown) => typeof value === "string" ? value.trim() : "";
const array = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const populated = (value: unknown) => Array.isArray(value) ? value.length > 0 :
  typeof value === "object" ? Object.keys(object(value)).length > 0 : Boolean(value);
const number = (value: unknown) => (
  (typeof value === "number" || /^\d+(?:\.\d+)?$/.test(string(value))) &&
  Number.isFinite(Number(value)) && Number(value) >= 0
) ? Number(value) : null;
const duration = (segment: Json) => number(object(segment.cost).duration ?? segment.duration);
const transitFare = (candidate: Json) => number(object(candidate.cost).transit_fee ?? candidate.cost);
const busType = /^(?:普通公交|公交线路|公交|公交车|快速公交|公交快线|长途汽车|长途客车|城际公交|机场巴士|机场大巴|旅游巴士|旅游专线|巴士)(?:线路)?$/;

export function decodeAmapBusRoute(payload: unknown): UrbanRoute | null {
  const body = object(payload);
  if (String(body.status) !== "1") return null;
  const routes: UrbanRoute[] = [];
  for (const [index, raw] of array(object(body.route).transits).entries()) {
    const item = object(raw);
    const segments = array(item.segments);
    const total = duration(item);
    if (!segments.length || total === null || total <= 0) continue;
    const rides: UrbanRide[] = [];
    let walking = 0;
    let rideTime = 0;
    let complete = true;
    for (const entry of segments) {
      const segment = object(entry);
      const walk = object(segment.walking);
      const bus = object(segment.bus);
      const buslines = array(bus.buslines);
      if (["railway", "taxi", "entrance", "exit", "ferry", "subway", "train", "rail", "driving", "ride", "bicycling"].some(key => populated(segment[key]))) {
        complete = false; break;
      }
      if (populated(walk)) {
        const walkTime = duration(walk);
        if (walkTime === null) { complete = false; break; }
        walking += walkTime;
      }
      if (!buslines.length) {
        if (populated(bus) || !populated(walk)) { complete = false; break; }
        continue;
      }
      // Buslines in one segment can be alternatives, not successive legs.
      // Reject a mixed-mode segment rather than misusing its timings or fare.
      if (buslines.some(line => !busType.test(string(object(line).type)))) { complete = false; break; }
      const line = object(buslines[0]);
      const from = string(object(line.departure_stop).name);
      const to = string(object(line.arrival_stop).name);
      const name = string(line.name);
      const seconds = duration(line);
      const via = array(line.via_stops).map(stop => string(object(stop).name));
      const expectedVia = number(line.via_num);
      if (!from || !to || !name || seconds === null || seconds <= 0 ||
          via.some(stop => !stop) || (expectedVia !== null && expectedVia !== via.length && via.length > 0)) {
        complete = false; break;
      }
      rideTime += seconds;
      rides.push({ lineId: `amap:${string(line.id) || name}`, line: name, mode: "bus", from, to, stops: [from, ...via, to], minutes: Math.ceil(seconds / 60), endpointsOnly: via.length === 0 && expectedVia !== 0 ? true : undefined });
    }
    if (!complete || !rides.length || walking + rideTime > total + 1) continue;
    routes.push({
      id: `amap:bus:${index}`,
      rides, minutes: total / 60, walkingMinutes: walking / 60,
      transferMinutes: 0, waitingMinutes: Math.max(0, total - walking - rideTime) / 60,
      fare: transitFare(item), estimated: true, operationVerified: false,
      note: "高德公交路线规划；耗时为参考，班次与运营情况未核实。",
    });
  }
  return routes.sort((a, b) => a.minutes - b.minutes)[0] ?? null;
}

const validPoint = ({ lon, lat }: Point) => Number.isFinite(lon) && Number.isFinite(lat) &&
  lon >= 73 && lon <= 135.1 && lat >= 17 && lat <= 54;
const coord = ({ lon, lat }: Point) => `${lon.toFixed(6)},${lat.toFixed(6)}`;
const amapCoord = (value: string) => /^\d{2,3}(?:\.\d{1,6})?,\d{2}(?:\.\d{1,6})?$/.test(value) &&
  validPoint({ lon: Number(value.split(",")[0]), lat: Number(value.split(",")[1]) });

/** Pass only validated points resolved from the server's rail station catalog, never request coordinates. */
export async function fetchAmapBusRoute(from: Point, to: Point, key?: string): Promise<UrbanRoute | null> {
  if (!key || !/^[\da-f]{32}$/i.test(key) || !validPoint(from) || !validPoint(to) || coord(from) === coord(to)) return null;
  const signal = AbortSignal.timeout(2500);
  async function provider(path: "/v3/assistant/coordinate/convert" | "/v3/geocode/regeo" | "/v5/direction/transit/integrated", params: Record<string, string>) {
    const url = new URL(path, "https://restapi.amap.com");
    url.search = new URLSearchParams({ ...params, key: key!, output: "json" }).toString();
    const response = await fetch(url, { signal, redirect: "error" });
    if (!response.ok) throw new Error("AMap unavailable");
    const data = object(await response.json());
    if (String(data.status) !== "1") throw new Error("AMap rejected request");
    return data;
  }
  async function cityCode(location: string) {
    const data = await provider("/v3/geocode/regeo", { location, extensions: "base" });
    const city = string(object(object(data.regeocode).addressComponent).citycode);
    return /^\d{3,4}$/.test(city) ? city : null;
  }
  // Official conversion → reverse geocoding (v5 requires both citycodes) → bus routing.
  try {
    const converted = await provider("/v3/assistant/coordinate/convert", { locations: `${coord(from)}|${coord(to)}`, coordsys: "gps" });
    const coords = string(converted.locations).split(";");
    if (coords.length !== 2 || !coords.every(amapCoord)) return null;
    const [origin, destination] = coords;
    const [city1, city2] = await Promise.all([cityCode(origin), cityCode(destination)]);
    if (!city1 || !city2) return null;
    return decodeAmapBusRoute(await provider("/v5/direction/transit/integrated", {
      origin, destination, city1, city2, strategy: "5", show_fields: "cost",
    }));
  } catch { return null; }
}
