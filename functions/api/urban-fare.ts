import { getCurrentUser } from "../_utils/auth";
import { isUrbanFareQuery, lookupUrbanFare } from "../../src/lib/urban-fares";
import { quoteFreeUrbanFare } from "../_lib/free-urban-fare";
import type { UrbanFareQuote } from "../../src/lib/urban-fares";
import { requestSlots } from "../_utils/request-slots";

const maximumBytes = 16384;
const cached = new Map<string, { until: number; value: { quote: UrbanFareQuote | null; reason: string } }>();
const slots = requestSlots(4, 35000);
const clients = new Map<string, { minute: number; count: number }>();
function reply(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Access-Control-Allow-Origin": "*", ...(status === 429 ? { "Retry-After": "30" } : {}) } });
}
export function onRequestGet() {
  return reply({ keyRequired: false, loginRequired: true, method: "官方免费查询和已核实票价表", cities: ["广州", "佛山", "北京", "上海", "深圳", "苏州", "成都", "重庆", "福州", "杭州", "青岛", "武汉", "兰州", "厦门", "香港", "澳门"], ticket: "当期普通成人单程票，金额与具体站对、产品绑定", currencies: ["CNY", "HKD", "MOP"], cacheHours: 6, limitation: "城市列入适配不代表全线、所有交通产品或未来日期均可报价。公交仅使用已核实一票制公告，分段票、未公开OD价格和来源暂不可用时保留缺口。" });
}
export function onRequestOptions() { return new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Access-Control-Max-Age": "86400" } }); }

export async function onRequestPost({ request, env }: { request: Request; env?: unknown }) {
  if (!await getCurrentUser(request, env).catch(() => null)) return reply({ error: "请先登录查看接驳费用明细。" }, 401);
  if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") return reply({ error: "请使用application/json。" }, 415);
  if (Number(request.headers.get("Content-Length")) > maximumBytes) return reply({ error: "票价请求过大。" }, 413);
  const reader = request.body?.getReader();
  if (!reader) return reply({ error: "缺少票价请求。" }, 400);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > maximumBytes) { await reader.cancel(); return reply({ error: "票价请求过大。" }, 413); }
      chunks.push(chunk.value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!isUrbanFareQuery(value) || Object.keys(value).some(key => !["city", "date", "route"].includes(key))) return reply({ error: "请提供city、date及含id/rides的完整route；不接受外部来源地址或自定票价。" }, 400);
    const local = lookupUrbanFare(value);
    if (local.quote) return reply(local);
    const key = JSON.stringify(value), hit = cached.get(key);
    if (hit && hit.until > Date.now()) return reply({ ...local, ...hit.value });
    const client = request.headers.get("CF-Connecting-IP") || "unidentified", minute = Math.floor(Date.now() / 60000);
    if (clients.size > 1000) for (const [address, entry] of clients) if (entry.minute !== minute) clients.delete(address);
    if (clients.size >= 1000 && !clients.has(client)) return reply({ quote: null, reason: "官方票价查询繁忙，请稍后重试" }, 429);
    const usage = clients.get(client);
    if (usage?.minute === minute && usage.count >= 60) return reply({ quote: null, reason: "官方票价查询繁忙，请稍后重试" }, 429);
    const slot = slots.acquire();
    if (!slot) return reply({ quote: null, reason: "官方票价查询繁忙，请稍后重试" }, 429);
    clients.set(client, { minute, count: usage?.minute === minute ? usage.count + 1 : 1 });
    try {
      const result = await quoteFreeUrbanFare(value);
      if (result.retryable) return reply({ ...local, quote: null, reason: result.reason }, 503);
      if (cached.size >= 500) cached.delete(cached.keys().next().value!);
      cached.set(key, { until: Date.now() + (result.quote ? 6 * 3600000 : 60000), value: result });
      return reply({ ...local, ...result });
    } finally { slots.release(slot); }
  } catch { return reply({ error: "票价请求不是有效JSON或读取失败。" }, 400); }
  finally { reader.releaseLock(); }
}
