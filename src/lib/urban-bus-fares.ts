import type { UrbanRoute } from "./urban-rail-types";

export type UrbanBusFareQuery = { city: string; date: string; route: Pick<UrbanRoute, "id" | "rides"> };
export type UrbanBusFareEvidence = {
  provider: string; line: string; amount: number; currency: "CNY"; charging: "flat-per-boarding";
  url: string; publisher: string; publishedAt: string; checkedAt: string; effectiveFrom: string;
  validThrough: string; validThroughBasis: "snapshot-cutoff-not-official-expiry";
  applicability: string; evidenceText: string;
};
export type UrbanBusFareQuote = {
  amount: number; currency: "CNY"; kind: "official-published"; source: string; url: string; checkedAt: string;
  city: string; from: string; to: string; operator: null; routeId: string; routeDate: string;
  lineIds: string[]; lines: string[]; stops: string[]; ticket: string; live: false;
  operationVerified: false; evidence: UrbanBusFareEvidence[];
};

const sourceUrl = "https://www.sz.gov.cn/cn/xxgk/bmtx/content/post_12780908.html";
const checkedAt = "2026-12-09";
const provider = "shenzhen-transport-public-bus-announcement";
const limitation = "仅覆盖深圳公告中的B656线、高峰专线84号成人单次一票制原价，不是全国公交票价源；分段票、未知线路、未经核验的站序及快照截止日以后的出行不报价。公告载明工作日服务、试运营，不保证实际开行或公告后未发生变更；不含卡券、换乘及人群优惠，不是实时售票金额。截止日是本地快照边界，不是官方政策失效日。";

const lines = [
  {
    line: "B656线", aliases: ["B656", "B656线"], amount: 1,
    stops: ["高新北地铁站D口", "海普瑞", "朗山路西", "直升机场", "通产集团（招呼站）", "豪威大厦西（招呼站）", "高新北地铁站D口"],
    applicability: "单环线，公告工作日7:30—10:00、17:00—19:30服务；2026-05-12起试运营。仅核验票价公告，不据日历推断调休、节假日或实际开行。",
  },
  {
    line: "高峰专线84号", aliases: ["高峰专线84号"], amount: 2,
    stops: ["大铲湾公交总站", "坪洲篮球公园", "富通城", "宝安一外初中部", "中英公学西", "豪业华庭", "深业新岸线西", "西岸花园"],
    applicability: "公告方向为大铲湾公交总站至西岸花园，工作日07:00—09:00服务；2026-05-12起试运营。未核验返向服务及调休、节假日或实际开行。",
  },
];

export const urbanBusFareCoverage = [{
  provider, city: "深圳", mode: "bus", lines: lines.map(line => line.line),
  validFrom: "2026-05-12", validThrough: checkedAt, checkedAt, url: sourceUrl,
  keyRequired: false, live: false, limitation,
}];

export type UrbanBusFareResult = { quote: UrbanBusFareQuote | null; reason: string; coverage: typeof urbanBusFareCoverage };

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const textField = (value: unknown, maximum = 300): value is string => typeof value === "string" && value.trim().length > 0 && value.length <= maximum;

function isQuery(value: unknown): value is UrbanBusFareQuery {
  if (!record(value) || !textField(value.city, 40) || !textField(value.date, 10) || !/^\d{4}-\d{2}-\d{2}$/.test(value.date)) return false;
  const date = new Date(`${value.date}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value.date) return false;
  const route = value.route;
  return record(route) && textField(route.id, 1000) && Array.isArray(route.rides) && route.rides.length > 0 && route.rides.length <= 20 && route.rides.every(ride =>
    record(ride) && ride.mode === "bus" && textField(ride.lineId, 100) && textField(ride.line) &&
    (ride.operator == null || textField(ride.operator, 150)) && textField(ride.from) && textField(ride.to) &&
    Array.isArray(ride.stops) && ride.stops.length >= 2 && ride.stops.length <= 400 && ride.stops.every(stop => textField(stop)));
}

export function lookupUrbanBusFare(value: unknown): UrbanBusFareResult {
  const coverage = structuredClone(urbanBusFareCoverage);
  const unavailable = (reason: string): UrbanBusFareResult => ({ quote: null, reason: `${reason} ${limitation}`, coverage });
  if (!isQuery(value)) return unavailable("请求缺少有效城市、日期或公交线路站序。");
  if (!["深圳", "深圳市"].includes(value.city.trim())) return unavailable("城市未覆盖。");
  if (value.date < "2026-05-12" || value.date > checkedAt) return unavailable("日期不在本快照适用范围。");
  const evidence: UrbanBusFareEvidence[] = [];
  for (const [rideIndex, ride] of value.route.rides.entries()) {
    const line = lines.find(candidate => candidate.aliases.includes(ride.line.trim()));
    if (!line || ride.operator != null) return unavailable("未核验线路或运营方绑定；公告未给出运营企业名称，不能替调用方认证运营方。");
    if (ride.from !== ride.stops[0] || ride.to !== ride.stops.at(-1)) return unavailable("起终点与站序不一致。");
    const matches = line.stops.some((stop, offset) => stop === ride.from &&
      offset + ride.stops.length <= line.stops.length && ride.stops.every((name, index) => name === line.stops[offset + index]));
    if (!matches) return unavailable("非公告中的连续同向站序；不推断反向、跨环或跳站区间。");
    if (rideIndex && value.route.rides[rideIndex - 1].to !== ride.from) return unavailable("公交换乘区间不连续。");
    evidence.push({
      provider, line: line.line, amount: line.amount, currency: "CNY", charging: "flat-per-boarding",
      url: sourceUrl, publisher: "深圳市交通运输局（深圳政府在线发布）", publishedAt: "2026-05-14", checkedAt,
      effectiveFrom: "2026-05-12", validThrough: checkedAt, validThroughBasis: "snapshot-cutoff-not-official-expiry",
      applicability: line.applicability, evidenceText: `票价：一票制${line.amount}元`,
    });
  }
  return {
    quote: {
      amount: evidence.reduce((total, item) => total + item.amount, 0), currency: "CNY", kind: "official-published",
      source: "深圳交通局公开公交线路票价公告（独立整理快照）", url: sourceUrl, checkedAt,
      city: "深圳", from: value.route.rides[0].from, to: value.route.rides.at(-1)!.to, operator: null,
      routeId: value.route.id, routeDate: value.date, lineIds: value.route.rides.map(ride => ride.lineId),
      lines: evidence.map(item => item.line), stops: value.route.rides.flatMap((ride, index) => ride.stops.slice(index ? 1 : 0)),
      ticket: "成人普通单次乘车公布原价（不含优惠）", live: false, operationVerified: false, evidence,
    },
    reason: limitation, coverage,
  };
}
