import { isUrbanFareQuery } from "../../src/lib/urban-fares";
import type { UrbanFareQuery, UrbanFareQuote } from "../../src/lib/urban-fares";
import stationIds from "../_data/urban-station-ids.json";
import { mtrFare } from "./mtr-fares";
import { quoteNamedMetroFare } from "./free-metro-name-fares";
import { lookupUrbanBusFare } from "../../src/lib/urban-bus-fares";
import { quoteMacauFare } from "./macau-fares";

type Result = { quote: UrbanFareQuote | null; reason: string; retryable?: boolean };
type ObjectValue = Record<string, unknown>;
const object = (value: unknown): value is ObjectValue => !!value && typeof value === "object" && !Array.isArray(value);
const normal = (name: string) => name.trim().replace(/\s/g, "").replace(/站$/, "");
export function exactAmount(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number" || typeof value === "string" && !/^\d+(?:\.\d{1,2})?$/.test(value.trim())) return null;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 && amount <= 1000000 && Math.abs(Math.round(amount * 100) - amount * 100) < .00001 ? amount : null;
}
export async function officialText(url: URL, fetcher: typeof fetch, referer: string, init: RequestInit = {}): Promise<string> {
  const response = await fetcher(url, { ...init, headers: { ...Object.fromEntries(new Headers(init.headers)), Accept: "application/json, text/plain, */*", "User-Agent": "Mozilla/5.0", Referer: referer }, redirect: "manual", signal: AbortSignal.timeout(10000) });
  if (!response.ok || Number(response.headers.get("Content-Length")) > 2097152 || !response.body) throw new Error("官方票价接口暂不可用");
  const reader = response.body.getReader(), chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 2097152) { await reader.cancel(); throw new Error("官方票价响应超出限制"); }
      chunks.push(chunk.value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return new TextDecoder().decode(bytes);
  } finally { reader.releaseLock(); }
}
export async function officialJson(url: URL, fetcher: typeof fetch, referer: string, init: RequestInit = {}): Promise<unknown> {
  return JSON.parse(await officialText(url, fetcher, referer, init));
}
function makeQuote(query: UrbanFareQuery, amount: number, source: string, url: string): UrbanFareQuote {
  const rides = query.route.rides;
  return { amount, currency: "CNY", kind: "operator", source, url, checkedAt: new Date().toISOString(), city: query.city,
    from: rides[0].from, to: rides.at(-1)!.to, operator: source, routeId: query.route.id, routeDate: query.date,
    lineIds: rides.map(ride => ride.lineId), lines: rides.map(ride => ride.line), stops: rides.flatMap((ride, index) => ride.stops.slice(index ? 1 : 0)),
    ticket: "成人普通单程票（当期公开票价）", live: true, evidence: [{ url, documentUrl: url, applicability: "官方站间查询原始金额，不含个性化优惠，不保证未来收费政策不变。" }] };
}
function stationCode(city: string, name: string) {
  const network = stationIds.networks.find(network => network.city === city);
  if (!network) return null;
  const matches = Object.entries(network.codes).filter(([station]) => normal(station) === normal(name));
  return matches.length === 1 ? matches[0][1][0] : null;
}
export async function quoteFreeUrbanFare(value: unknown, fetcher: typeof fetch = fetch): Promise<Result> {
  if (!isUrbanFareQuery(value)) return { quote: null, reason: "城市、日期或交通行程无效" };
  if (value.route.rides.every(ride => ride.mode === "bus")) {
    const result = lookupUrbanBusFare(value);
    return result.quote ? { quote: { ...makeQuote(value, result.quote.amount, result.quote.source, result.quote.url), live: false }, reason: result.reason } : { quote: null, reason: "该公交段尚缺公开站对收费数据；一票制公告未匹配，不采用起步价、最高价或里程估价" };
  }
  if (value.route.rides.some(ride => !["subway", "light_rail", "monorail", "maglev", "suburban", "people_mover", "tram", "funicular"].includes(ride.mode))) return { quote: null, reason: "该制式尚无匹配的官方站间票价接口" };
  const city = value.city.replace(/市$/, ""), from = value.route.rides[0].from, to = value.route.rides.at(-1)!.to;
  try {
    if (city === "澳门" || city === "澳門") {
      const result = quoteMacauFare(value.route, value.date);
      return result ? { quote: { ...makeQuote(value, result.amount, result.source, result.url), currency: result.currency, live: false }, reason: "澳门元公布票价，按官方站数规则计价，未按几何距离估算" } : { quote: null, reason: "澳门轻轨线路站序、票种或日期不符合已核实的官方计价规则" };
    }
    if (["成都", "重庆", "福州", "杭州", "青岛", "武汉"].includes(city) && value.route.rides.every(ride => ["subway", "monorail"].includes(ride.mode))) {
      if (city === "福州" && value.route.rides.some(ride => /滨海快线/.test(ride.line))) return { quote: null, reason: "滨海快线需按具体快线产品核价，未套用普通线网价格" };
      const result = await quoteNamedMetroFare(city, from, to, fetcher);
      return result ? { quote: makeQuote(value, result.amount, result.source, result.url), reason: "" } : { quote: null, reason: `${city}官方未返回与该行程一致的完整票价` };
    }
    if (city === "兰州" && value.route.rides.every(ride => ride.mode === "subway")) {
      const url = new URL("https://www.lzgdjt.com/lzgd/template/js/fareData.js"), text = await officialText(url, fetcher, "https://www.lzgdjt.com/lzgd/serve.jsp");
      const match = text.match(/^\s*window\.fareData\s*=\s*(\{[\s\S]*\})\s*;?\s*$/);
      if (match) {
        const matrix: unknown = JSON.parse(match[1]);
        if (object(matrix)) {
          const origins = Object.keys(matrix).filter(name => normal(name) === normal(from));
          const destinations = Object.keys(matrix).filter(name => normal(name) === normal(to));
          if (origins.length === 1 && destinations.length === 1) {
            const row = matrix[origins[0]], reverse = matrix[destinations[0]];
            const amount = object(row) ? exactAmount(row[destinations[0]]) : null;
            if (amount != null && object(reverse) && exactAmount(reverse[origins[0]]) === amount) return { quote: { ...makeQuote(value, amount, "兰州轨道交通官方站间票价表", url.href), live: false }, reason: "" };
          }
        }
      }
      return { quote: null, reason: "兰州官方票价表未提供可交叉核对的站对金额" };
    }
    if (city === "香港") {
      const airport = value.route.rides.some(ride => /機場快[綫线]|机场快线|Airport Express/i.test(ride.line));
      const result = await mtrFare(from, to, airport, fetcher);
      return result ? { quote: { ...makeQuote(value, result.amount, result.source, result.url), currency: result.currency, live: false }, reason: "港币原价，不作人民币汇率换算" } : { quote: null, reason: "港铁官方表未提供该产品、站对的成人单程票价" };
    }
    if (city === "深圳" && value.route.rides.every(ride => ride.mode === "subway")) {
      const start = stationCode(city, from), end = stationCode(city, to);
      if (!start || !end) return { quote: null, reason: "尚未找到唯一的深圳官方站码" };
      const url = new URL("https://www.szmc.net/algorithm/Ticketing/MinTimeJson.do");
      url.search = new URLSearchParams({ departureStation: start, arriveStation: end, ridingType: "0" }).toString();
      const data = await officialJson(url, fetcher, "https://www.szmc.net/map/");
      if (object(data) && String(data.qidiancode) === start && String(data.zhondiancode) === end && typeof data.starStation === "string" && typeof data.terminus === "string" && normal(data.starStation) === normal(from) && normal(data.terminus) === normal(to)) {
        const amount = exactAmount(data.ticketPrice);
        if (amount != null) return { quote: makeQuote(value, amount, "深圳地铁官方普通单程票价", url.href), reason: "" };
      }
      return { quote: null, reason: "深圳官方站码、站名或普通票价未匹配" };
    }
    if (city === "苏州" && value.route.rides.every(ride => ride.mode === "subway")) {
      const start = stationCode(city, from), end = stationCode(city, to);
      if (!start || !end) return { quote: null, reason: "尚未找到唯一的苏州官方站码" };
      const url = new URL("https://www.sz-mtr.com/admin/getTransTickets.do");
      url.search = new URLSearchParams({ sid: start }).toString();
      const data = await officialJson(url, fetcher, "https://www.sz-mtr.com/service/guide/map/index_zh.html");
      const matches = Array.isArray(data) ? data.filter(row => object(row) && String(row.id) === end) : [];
      const prices = matches.map(row => object(row) ? exactAmount(row.price) : null);
      if (prices.length && prices.every(amount => amount != null && amount === prices[0])) return { quote: makeQuote(value, prices[0]!, "苏州轨道交通官方站间票价", url.href), reason: "" };
      return { quote: null, reason: "苏州官方目的站票价未匹配" };
    }
    if (city === "厦门" && value.route.rides.every(ride => ride.mode === "subway")) {
      const start = stationCode(city, from), end = stationCode(city, to);
      if (!start || !end) return { quote: null, reason: "尚未找到唯一的厦门官方站码" };
      const url = new URL("https://www.xmgdjt.com.cn/api/transit/fare/route");
      url.search = new URLSearchParams({ startStationId: start, endStationId: end, fareType: "1" }).toString();
      const data = await officialJson(url, fetcher, "https://www.xmgdjt.com.cn/");
      const matches = Array.isArray(data) ? data.filter(row => object(row) && String(row.startStationId) === start && String(row.endStationId) === end && typeof row.startStationName === "string" && typeof row.endStationName === "string" && normal(row.startStationName) === normal(from) && normal(row.endStationName) === normal(to)) : [];
      const prices = matches.map(row => object(row) ? exactAmount(row.fare) : null);
      if (prices.length && prices.every(amount => amount != null && amount === prices[0])) return { quote: makeQuote(value, prices[0]!, "厦门地铁官方成人单程票价", url.href), reason: "" };
      return { quote: null, reason: "厦门官方未返回与站码和站名一致的票价" };
    }
    if (city === "上海") {
      if (value.route.rides.some(ride => ride.mode !== "subway" || /磁浮|磁悬浮|机场联络|市域|金山铁路/.test(ride.line))) return { quote: null, reason: "该上海行程含独立计费产品，未套用普通地铁票价" };
      const start = stationCode(city, from), end = stationCode(city, to);
      if (!start || !end) return { quote: null, reason: "尚未找到唯一的上海官方站码" };
      const url = new URL("https://m.shmetro.com/interface/plantrip/pt.aspx");
      url.search = new URLSearchParams({ func: "plantrip", startId: start, endId: end, planTime: "12:00", week: "3", ticket: "oneWay", type: "0" }).toString();
      const data = await officialJson(url, fetcher, "https://m.shmetro.com/");
      if (object(data) && typeof data.startStName === "string" && typeof data.endStName === "string" && normal(data.startStName) === normal(from) && normal(data.endStName) === normal(to) && Array.isArray(data.pathList)) {
        const prices = data.pathList.map(path => object(path) ? exactAmount(path.price) : null);
        if (prices.length && prices.every(price => price != null && price === prices[0])) return { quote: makeQuote(value, prices[0]!, "上海地铁官方票价查询", url.href), reason: "" };
      }
      return { quote: null, reason: "上海地铁未返回一致且与上下车站相符的单程票价" };
    }
    if (city === "北京") {
      const url = new URL("https://map.bjsubway.com/searchstartend");
      url.search = new URLSearchParams({ start: from, end: to, mintype: "1", time: "12:00" }).toString();
      const data = await officialJson(url, fetcher, "https://map.bjsubway.com/");
      if (object(data) && data.result === "success" && Array.isArray(data.fangan)) {
        const matching = data.fangan.some(plan => {
          if (!object(plan) || !Array.isArray(plan.p)) return false;
          const stops = plan.p.flatMap(part => Array.isArray(part) ? part : []);
          return Array.isArray(stops[0]) && Array.isArray(stops.at(-1)) && normal(String(stops[0][1])) === normal(from) && normal(String(stops.at(-1)![1])) === normal(to);
        });
        const amount = exactAmount(data.price);
        if (matching && amount != null) return { quote: makeQuote(value, amount, "北京地铁官方票价查询", url.href), reason: "" };
      }
      return { quote: null, reason: "北京地铁未返回可确认的该站对票价" };
    }
    return { quote: null, reason: "当地官方免费票价接口尚未接入，未采用估算金额" };
  } catch { return { quote: null, reason: "官方票价查询暂不可用，可稍后重试", retryable: true }; }
}
