import { useAuthStore } from "@/hooks/useAuthStore";
import { railApiUrl, readRailResponse, retryRailGateway } from "./rail-api";
import type { UrbanRoute } from "./urban-rail-types";
import type { TripFareQuote } from "./rail-trip-prices";

export type FareTask = { key: string; route: UrbanRoute; date: string; city?: string };
export type FareLookup = { quote: TripFareQuote | null; reason: string };
let areas: Promise<Map<string, string>> | undefined;
const results = new Map<string, { until: number; value: FareLookup }>();
export function urbanFareCity(area: string) {
  if (/澳[门門]/.test(area)) return "澳门";
  if (/香港|港[铁鐵]|^MTR$/.test(area)) return "香港";
  return area.replace(/(?:地铁|地鐵|轨道交通|軌道交通|轻轨|輕軌|有轨电车|有軌電車|单轨|單軌|市域|捷运|捷運).*$/, "");
}
export function urbanFareKey(route: UrbanRoute, date: string, city?: string) {
  return JSON.stringify([date, city ? urbanFareCity(city) : "", route.id, route.rides.map(ride => [ride.lineId, ride.line, ride.mode, ride.operator, ride.from, ride.to, ride.stops])]);
}
export async function requestUrbanFare(task: FareTask, signal: AbortSignal): Promise<FareLookup> {
  signal.throwIfAborted();
  const cached = results.get(task.key);
  if (cached && cached.until > Date.now()) return cached.value;
  let city = task.city ? urbanFareCity(task.city) : undefined;
  if (!city) {
    const index = await (areas ??= import("./urban-rail-loader").then(({ loadUrbanRailNetwork }) => loadUrbanRailNetwork()).then(network => {
      const stops = new Map(network.stops.map(stop => [stop.id, stop.area]));
      return new Map(network.lines.map(line => [line.id, urbanFareCity(stops.get(line.stops[0]) || "")]));
    }));
    city = index.get(task.route.rides[0]?.lineId);
  }
  signal.throwIfAborted();
  if (!city) return { quote: null, reason: "尚未找到唯一的乘车城市，未套用其他城市票价" };
  const endpoint = railApiUrl(new URLSearchParams()).replace(/\/api\/rail\?$/, "/api/urban-fare");
  const body = JSON.stringify({ city, date: task.date, route: task.route });
  const data = await retryRailGateway(async () => {
    const token = useAuthStore.getState().token;
    const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body, signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]), cache: "no-store" });
    return readRailResponse<{ quote?: { amount?: unknown; currency?: string; kind?: string; source?: string; ticket?: string; url?: string; routeId?: string; routeDate?: string; checkedAt?: string }; reason?: string }>(response);
  }, signal);
  const quote = data.quote;
  const amount = quote?.amount;
  const valid = quote?.routeId === task.route.id && quote.routeDate === task.date && ["CNY", "HKD", "MOP"].includes(quote.currency || "") && typeof amount === "number" && Number.isFinite(amount) && amount >= 0 && amount <= 1000000 && Math.abs(amount * 100 - Math.round(amount * 100)) < .00001 && typeof quote.source === "string" && quote.source.trim();
  const url = quote?.url && /^https?:\/\//.test(quote.url) ? quote.url : undefined;
  const value: FareLookup = { quote: valid ? { amount: amount as number, currency: quote!.currency as "CNY" | "HKD" | "MOP", source: `${quote!.ticket ? `${quote!.ticket} · ` : ""}${quote!.source} · 核验 ${quote!.checkedAt?.slice(0, 10) || task.date}`, url, kind: quote!.kind === "provider" ? "provider" : "operator" } : null, reason: valid ? "" : data.reason || "来源未返回匹配该日期和线路的完整票价" };
  if (results.size >= 1000) results.delete(results.keys().next().value!);
  results.set(task.key, { until: Date.now() + (value.quote ? 5 * 60000 : 60000), value });
  return value;
}
