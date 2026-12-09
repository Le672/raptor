export type FreeBusFareQuery = {
  city: string; date: string; line: string; boarding: string; alighting: string;
  direction: 1 | 2; stops?: string[];
};
export type FreeBusFareQuote = {
  amount: number; currency: "CNY"; kind: "public-third-party";
  city: string; line: string; boarding: string; alighting: string; direction: 1 | 2;
  boardingOrder: number; alightingOrder: number; stops: string[];
  charging: "flat-per-boarding"; flatFareBasis: "single-price-in-complete-line-detail";
  source: string; url: string; documentUrl: string; request: { type: "line"; city: string; line: string; direction: 1 | 2 };
  sourcePrice: string; sourceUpdatedAt: string; checkedAt: string; requestId: string | null;
  applicableDate: string; dateBasis: "current-query-not-policy-effective-date";
  ticket: string; operationVerified: false;
};
export type FreeBusFareResult = { quote: FreeBusFareQuote | null; reason: string };

const endpoint = "https://v1.apizero.cn/api/bus-realtime";
const documentUrl = "https://apizero.cn/aidocs/bus-realtime/raw.md";
const limit = 262144;
const limitation = "第三方公开线路详情，非运营方核定OD票价；仅从完整单向站序中读取单一金额，不以起步价或最高价代替分段票价。仅适用查询当日，不认证实际开行，不含卡券、换乘或人群优惠。文档匿名额度仅5次/日，不足以承诺全国生产可用性；不重试、不借用密钥或绕过访问限制。";

export const freeBusFareResearch = {
  checkedAt: "2026-12-09", endpoint, documentUrl, anonymousRequestsPerDay: 5,
  cityListReportedCount: 727, cityListIsNotVerifiedFareCoverage: true,
  verifiedDetails: [
    { city: "长沙", line: "401路", direction: 1, stopCount: 25, price: "2元", result: "single-price", requestId: "mxfhm7ny86e403ee" },
    { city: "上海", line: "13路", direction: 1, stopCount: 18, price: "2元", result: "single-price", requestId: "mxfhmlb3c390fc6a" },
    { city: "北京", line: "1路", direction: 1, stopCount: 33, price: "2~7元", result: "range-rejected", requestId: "mxfhmbpx1a08b91d" },
  ],
  rejectedSearch: { city: "上海", line: "1", httpStatus: 400, businessCode: 4000, reason: "未找到唯一线路；不能选候选线路冒充1路" },
  baidu: { url: "https://map.baidu.com/?qt=s&wd=1%E8%B7%AF&c=131&city_limit=true&output=json", httpStatus: 200, fields: { "result.anti_session.need_recaptcha": true, content: [[]], error: 0 }, result: "captcha-stopped-without-detail-or-other-city-requests" },
  limitation,
};

const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const textField = (value: unknown, maximum = 200): value is string => typeof value === "string" && value.trim().length > 0 && value.length <= maximum;
const lineName = (value: string) => /^\d+$/.test(value.trim()) ? `${value.trim()}路` : value.trim();
const cityName = (value: string) => value.trim().replace(/市$/, "");
const chinaDate = (date: Date) => new Date(date.getTime() + 8 * 3600000).toISOString().slice(0, 10);

export function parseFlatBusPrice(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = /^(?:一票制)?(\d{1,3}(?:\.\d{1,2})?)元$/.exec(value.trim());
  if (!match) return null;
  const amount = Number(match[1]);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

function isQuery(value: unknown): value is FreeBusFareQuery {
  if (!object(value) || !textField(value.city, 40) || !/^[\u3400-\u9fff·]+$/.test(value.city.trim()) ||
    !textField(value.line, 80) || !textField(value.boarding) || !textField(value.alighting) ||
    !textField(value.date, 10) || !/^\d{4}-\d{2}-\d{2}$/.test(value.date) || ![1, 2].includes(Number(value.direction)) || typeof value.direction !== "number") return false;
  const date = new Date(`${value.date}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value.date &&
    (value.stops === undefined || Array.isArray(value.stops) && value.stops.length >= 2 && value.stops.length <= 500 && value.stops.every(stop => textField(stop)));
}

async function publicDetail(request: FreeBusFareQuote["request"], fetcher: typeof fetch): Promise<unknown> {
  const response = await fetcher(endpoint, {
    method: "POST", headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(request), redirect: "error", signal: AbortSignal.timeout(8000),
  });
  if (!response.ok || !response.body || !response.headers.get("Content-Type")?.toLowerCase().includes("application/json") || Number(response.headers.get("Content-Length")) > limit) {
    await response.body?.cancel();
    throw new Error("公开线路源不可用或要求鉴权、验证码、限流；停止该次查询，不尝试绕过。");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > limit) { await reader.cancel(); throw new Error("公开线路详情过大。"); }
      chunks.push(chunk.value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder().decode(bytes));
}

export async function quoteFreeBusFare(value: unknown, fetcher: typeof fetch = fetch, now = new Date()): Promise<FreeBusFareResult> {
  const unavailable = (reason: string): FreeBusFareResult => ({ quote: null, reason: `${reason} ${limitation}` });
  if (!isQuery(value) || !Number.isFinite(now.getTime())) return unavailable("缺少有效城市、具体路号、上下车站、方向或日期。");
  if (value.date !== chinaDate(now)) return unavailable("公开源没有历史或未来收费生效记录，仅查询中国时间当日。");
  const request: FreeBusFareQuote["request"] = { type: "line", city: cityName(value.city), line: lineName(value.line), direction: value.direction };
  try {
    const payload = await publicDetail(request, fetcher);
    if (!object(payload) || payload.code !== 0 || !object(payload.data) ||
      typeof payload.msg === "string" && /captcha|验证码|鉴权|限流/i.test(payload.msg)) return unavailable("未返回唯一可用线路详情，或要求验证码/鉴权/限流。");
    const data = payload.data;
    if (data.city !== request.city || data.line !== request.line || data.direction !== request.direction) return unavailable("城市、具体线路或行车方向不匹配。");
    if (!textField(data.updated_at, 19) || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(data.updated_at)) return unavailable("缺少数据生成日期。");
    const generatedAt = Date.parse(`${data.updated_at.replace(" ", "T")}+08:00`);
    if (!Number.isFinite(generatedAt) || data.updated_at.slice(0, 10) !== value.date || generatedAt > now.getTime() + 300000 || generatedAt < now.getTime() - 86400000) return unavailable("线路数据不是当日有效快照。");
    if (!Array.isArray(data.stops) || data.stops.length < 2 || data.stops.length > 500 || data.stop_count !== data.stops.length ||
      !data.stops.every((stop, index) => object(stop) && textField(stop.name) && stop.order === index + 1)) return unavailable("缺少完整、连续的单向线路详情。");
    const stops = data.stops.map(stop => (stop as { name: string }).name);
    if (data.start !== stops[0] || data.end !== stops.at(-1)) return unavailable("线路首末站与完整站序不一致。");
    const boarding = value.boarding.trim(), alighting = value.alighting.trim();
    const origins = stops.flatMap((name, index) => name === boarding ? [index] : []);
    const destinations = stops.flatMap((name, index) => name === alighting ? [index] : []);
    if (origins.length !== 1 || destinations.length !== 1 || destinations[0] <= origins[0]) return unavailable("上下车站不属于该单向线路，或同名站存在歧义；不推断反向或跨环行程。");
    const segment = stops.slice(origins[0], destinations[0] + 1);
    if (value.stops && (value.stops.length !== segment.length || value.stops.some((stop, index) => stop !== segment[index]))) return unavailable("请求站序与该线路上下车区间不一致。");
    const amount = parseFlatBusPrice(data.price);
    if (amount == null) return unavailable("票价是分段、范围、季节性或其它非单一金额，缺少该站对收费数据，不返回起步价或最高价。");
    return { quote: {
      amount, currency: "CNY", kind: "public-third-party", city: request.city, line: request.line,
      boarding, alighting, direction: request.direction, boardingOrder: origins[0] + 1, alightingOrder: destinations[0] + 1, stops: segment,
      charging: "flat-per-boarding", flatFareBasis: "single-price-in-complete-line-detail",
      source: "极数本源匿名公开公交线路详情（非运营方）", url: endpoint, documentUrl, request,
      sourcePrice: data.price as string, sourceUpdatedAt: data.updated_at, checkedAt: now.toISOString(),
      requestId: textField(payload.request_id, 100) ? payload.request_id : null,
      applicableDate: value.date, dateBasis: "current-query-not-policy-effective-date",
      ticket: "成人普通乘车单一公布价（不含优惠）", operationVerified: false,
    }, reason: limitation };
  } catch { return unavailable("公开线路详情请求失败或访问受限；未重试，不使用估算或其它来源最低价补位。"); }
}
