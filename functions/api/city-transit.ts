import { busNetwork, cityCoordinateSources, resolveCityPoint } from "../../src/lib/city-transit";
import type { CityTransitResult } from "../../src/lib/city-transit";
import { metres, UrbanRailPlanner } from "../../src/lib/urban-rail";
import type { Station } from "../../src/lib/rail-tickets";

const OVERPASS = "https://overpass-api.de/api/interpreter";
const MAX_BYTES = 4 * 1024 * 1024;
const cache = new Map<string, { until: number; result: CityTransitResult }>();
const pending = new Map<string, Promise<CityTransitResult>>();
const clients = new Map<string, { at: number; count: number }>();
let active = 0, nextStart = 0;

function reply(body: unknown, status = 200, ttl = 0) {
  return Response.json(body, { status, headers: { "Cache-Control": ttl ? `public, max-age=${ttl}` : "no-store", "Access-Control-Allow-Origin": "*", "X-Content-Type-Options": "nosniff", ...(status === 429 ? { "Retry-After": "15" } : {}) } });
}

export function transitBounds(from: { lat: number; lon: number }, to: { lat: number; lon: number }) {
  if (![from.lat, from.lon, to.lat, to.lon].every(Number.isFinite) || Math.abs(from.lat) > 85 || Math.abs(to.lat) > 85 || Math.abs(from.lon) > 180 || Math.abs(to.lon) > 180 || metres(from, to) > 50000) return null;
  const south = Math.min(from.lat, to.lat) - .025, north = Math.max(from.lat, to.lat) + .025;
  const west = Math.min(from.lon, to.lon) - .035, east = Math.max(from.lon, to.lon) + .035;
  if (north - south > .6 || east - west > .8) return null;
  return [south, west, north, east].map(value => value.toFixed(5)).join(",");
}

async function limitedJson(response: Response) {
  if (!response.ok || !response.body || Number(response.headers.get("content-length")) > MAX_BYTES) throw new Error("公交来源暂不可用或资料过大");
  const reader = response.body.getReader(), chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const chunk = await reader.read(); if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > MAX_BYTES) throw new Error("公交来源超出资料上限");
      chunks.push(chunk.value);
    }
  } catch (error) { await reader.cancel().catch(() => undefined); throw error; }
  finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function queryBus(from: Station, to: Station): Promise<CityTransitResult> {
  const sources = await cityCoordinateSources();
  const start = resolveCityPoint(from, sources.anchors, sources.coordinates), end = resolveCityPoint(to, sources.anchors, sources.coordinates);
  const checkedAt = new Date().toISOString();
  if (!start || !end) return { route: null, reason: "缺少唯一可核实的铁路站坐标，未生成公交路线。", checkedAt };
  const bounds = transitBounds(start, end);
  if (!bounds) return { route: null, reason: "站间距离超出有限公交查询范围，请在地图核实。", checkedAt };
  const query = `[out:json][timeout:15][maxsize:8388608];rel["type"="route"]["route"="bus"](${bounds})->.routes;.routes out body;node(r.routes);out body;`;
  const response = await fetch(OVERPASS, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams({ data: query }), signal: AbortSignal.timeout(20000) });
  const anchors = [{ ...start, name: from.name, code: from.code }, { ...end, name: to.name, code: to.code }];
  const network = busNetwork(await limitedJson(response), anchors, from.city || "");
  const route = new UrbanRailPlanner(network).route(from, to);
  if (route) route.note = "公交线路与有向站序来自 OpenStreetMap；按 15 km/h、站间停靠及默认候车时间估算，非实时路况或时刻表。首末班、运营与票价未知；有限范围及不完整站序可能遗漏线路。";
  return { route, reason: route ? "" : "有限开放数据未找到完整可达公交站序，不代表没有公交或地铁；请打开地图核实。", checkedAt };
}

export async function onRequestGet({ request }: { request: Request }) {
  const params = new URL(request.url).searchParams;
  const from: Station = { code: params.get("from") || "", name: params.get("fromName") || "", city: params.get("city") || "", pinyin: "" };
  const to: Station = { code: params.get("to") || "", name: params.get("toName") || "", city: from.city, pinyin: "" };
  const allowed = new Set(["from", "to", "fromName", "toName", "city"]);
  if ([...params.keys()].some(key => !allowed.has(key) || params.getAll(key).length !== 1) || ![from, to].every(station => /^[A-Z]{3}$/.test(station.code) && station.name.length > 0 && station.name.length <= 60) || !from.city || from.city.length > 40 || from.code === to.code) return reply({ error: "请提供两个不同的官方铁路站代码、站名与同城名称；不接受坐标或外部查询地址。" }, 400);
  const key = JSON.stringify([from.code, from.name, to.code, to.name, from.city]);
  const cached = cache.get(key);
  if (cached && cached.until > Date.now()) return reply(cached.result, 200, Math.max(1, Math.floor((cached.until - Date.now()) / 1000)));
  const existing = pending.get(key);
  if (existing) { try { return reply(await existing, 200, 60); } catch { return reply({ error: "公交来源暂不可用，请稍后在地图核实。" }, 503); } }
  const ip = request.headers.get("CF-Connecting-IP") || "unknown", now = Date.now();
  const client = clients.get(ip);
  const budget = client && now - client.at < 60000 ? client : { at: now, count: 0 };
  if (budget.count >= 10 || active >= 2 || now < nextStart) return reply({ error: "公交查询繁忙或频率过高，请稍后重试或打开地图。" }, 429);
  budget.count++; clients.set(ip, budget);
  if (clients.size > 512) clients.delete(clients.keys().next().value!);
  active++; nextStart = now + 1000;
  const task = queryBus(from, to); pending.set(key, task);
  try {
    const result = await task, ttl = result.route ? 21600 : 900;
    if (cache.size >= 64) cache.delete(cache.keys().next().value!);
    cache.set(key, { until: Date.now() + ttl * 1000, result });
    return reply(result, 200, ttl);
  } catch { return reply({ error: "公交开放数据超时、不完整或暂不可用；未生成路线，请打开地图核实。" }, 503); }
  finally { active--; pending.delete(key); }
}
