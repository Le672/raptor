import type { UrbanRoute } from "./urban-rail-types";
import matrix from "./urban-fares-guangzhou.json";

export type UrbanFareRoute = Pick<UrbanRoute, "id" | "rides">;
export type UrbanFareQuery = { city: string; date: string; route: UrbanFareRoute };
export type UrbanFareEvidence = { url: string; documentUrl: string; sheet?: string; cell?: string; reverseCell?: string; sha256?: string; applicability: string };
export type UrbanFareQuote = {
  amount: number; currency: "CNY" | "HKD" | "MOP"; kind: "operator" | "provider"; source: string; url: string; checkedAt: string;
  city: string; from: string; to: string; operator: string; routeId: string; routeDate: string;
  lineIds: string[]; lines: string[]; stops: string[]; ticket: string; live: boolean; evidence: UrbanFareEvidence[];
};
export type UrbanFareResult = { quote: UrbanFareQuote | null; reason: string; coverage: typeof urbanFareCoverage };

const checkedAt = matrix.checkedAt;
const verifiedDate = checkedAt.slice(0, 10);
const officialUrl = "https://fgw.gz.gov.cn/gkmlpt/content/10/10458/post_10458674.html";
const limitation = "广佛线网357个站名的成人普通单程票，读取两版官方核定站间表中金额相同的单元格。非实时售票接口，优惠、机场/APM等独立计费与全国其他城市尚未覆盖；运营状况仍需核实。";
export const urbanFareCoverage = [{ provider: "guangzhou-official-od-snapshot", city: "广州", operator: "广州地铁运营集团有限公司", mode: "subway", validFrom: verifiedDate, validThrough: new Date(Date.parse(verifiedDate) + 15 * 86400000).toISOString().slice(0, 10), checkedAt, url: officialUrl, limitation }];

const operators = new Set(["广州地铁运营集团有限公司", "广州地铁集团有限公司", "广州地铁"]);
const foshanOperators: Record<string, ReadonlySet<string>> = {
  "佛山地铁二号线": new Set(["佛山市地铁运营有限公司"]),
  "佛山地铁三号线": new Set(["佛山市轨道交通发展有限公司"]),
};
const foshanLines: Record<string, string> = { "二号线": "佛山地铁二号线", "三号线": "佛山地铁三号线" };
const stationName = (name: string, line?: string) => {
  const value = name.trim();
  if (value === "广州南") return "广州南站";
  // The official matrix writes this uncommon Guangfo station character as two glyphs.
  if (line === "广佛线" && value === "𧒽岗") return "虫雷岗";
  return value;
};
const textField = (value: unknown, maximum = 100): value is string => typeof value === "string" && value.trim().length > 0 && value.length <= maximum;
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

export function isUrbanFareQuery(value: unknown): value is UrbanFareQuery {
  if (!record(value) || !textField(value.city, 40) || !textField(value.date, 10) || !/^\d{4}-\d{2}-\d{2}$/.test(value.date)) return false;
  const date = new Date(`${value.date}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value.date) return false;
  const route = value.route;
  return record(route) && textField(route.id, 1000) && Array.isArray(route.rides) && route.rides.length > 0 && route.rides.length <= 20 && route.rides.every(ride =>
    record(ride) && textField(ride.lineId) && textField(ride.line, 300) && textField(ride.mode, 30) &&
    (ride.operator == null || textField(ride.operator, 150)) && textField(ride.from) && textField(ride.to) &&
    Array.isArray(ride.stops) && ride.stops.length >= 2 && ride.stops.length <= 400 && ride.stops.every(stop => textField(stop)));
}

function guangzhouQuote(query: UrbanFareQuery): UrbanFareQuote | null {
  const verifiedAt = Date.parse(`${verifiedDate}T00:00:00Z`), travelAt = Date.parse(`${query.date}T00:00:00Z`);
  const city = query.city.trim().replace(/(?:市)?(?:地铁|轨道交通)$|市$/g, "");
  if (!["广州", "佛山"].includes(city) || travelAt < verifiedAt || travelAt > verifiedAt + 15 * 86400000) return null;
  const numbers: Record<string, string> = { "1": "一", "2": "二", "3": "三", "4": "四", "5": "五", "6": "六", "7": "七", "8": "八", "9": "九", "10": "十", "11": "十一", "12": "十二", "13": "十三", "14": "十四", "18": "十八", "21": "二十一", "22": "二十二" };
  const verifiedLines = matrix.lines as Record<string, string[]>;
  const matched: { name: string; operator: string; stops: string[] }[] = [];
  for (const ride of query.route.rides) {
    if (ride.mode !== "subway" || !ride.operator) return null;
    const label = ride.line.trim().split(/[：:（(]/)[0].replace(/\s/g, "").replace(/^广州/, "").replace(/^地铁/, "").replace(/\d+/g, number => numbers[number] || number);
    const candidate = foshanLines[label] || label;
    const name = foshanOperators[candidate]?.has(ride.operator) ? candidate : label;
    // Match the line and its operator as a pair: line numbers and stop names recur across cities.
    if (foshanOperators[name] ? !foshanOperators[name].has(ride.operator) : !operators.has(ride.operator)) return null;
    const sequence = verifiedLines[name], stops = ride.stops.map(stop => stationName(stop, name));
    if (!sequence || stops[0] !== stationName(ride.from, name) || stops.at(-1) !== stationName(ride.to, name)) return null;
    const indexes = stops.map(stop => sequence.indexOf(stop));
    const direction = Math.sign(indexes.at(-1)! - indexes[0]);
    if (!direction || indexes.some(index => index < 0) || indexes.slice(1).some((index, offset) => Math.sign(index - indexes[offset]) !== direction)) return null;
    matched.push({ name, operator: foshanOperators[name] ? ride.operator : "广州地铁运营集团有限公司", stops });
  }
  if (city === "佛山" && !matched.some(ride => ride.name === "广佛线" || foshanOperators[ride.name])) return null;
  if (matched.slice(1).some((ride, index) => ride.stops[0] !== matched[index].stops.at(-1))) return null;
  const from = matched[0].stops[0], to = matched.at(-1)!.stops.at(-1)!;
  const routeOperators = [...new Set(matched.map(ride => ride.operator))];
  const origin = matrix.stations.indexOf(from), destination = matrix.stations.indexOf(to);
  if (origin < 0 || destination < 0 || from === to) return null;
  const encoded = matrix.matrix[origin][destination];
  if (!encoded || encoded === "_") return null;
  const amount = parseInt(encoded, 36), stops = matched.flatMap((ride, index) => ride.stops.slice(index ? 1 : 0));
  const cell = (row: number, column: number) => {
    let letters = "";
    for (let remaining = column; remaining > 0; remaining = Math.floor((remaining - 1) / 26)) letters = String.fromCharCode(65 + (remaining - 1) % 26) + letters;
    return `${letters}${row}`;
  };
  const evidenceCell = (version: number, reverse = false) => cell(matrix.positions[reverse ? destination : origin][version][0], matrix.positions[reverse ? origin : destination][version][1]);
  return {
    amount, currency: "CNY", kind: "operator", source: "广州、佛山发改部门核定站间票价表（两版金额交叉一致）", url: officialUrl, checkedAt,
    city, from, to, operator: routeOperators.join("／"), routeId: query.route.id, routeDate: query.date,
    lineIds: query.route.rides.map(ride => ride.lineId), lines: query.route.rides.map(ride => ride.line), stops, ticket: "成人普通单程票", live: false,
    evidence: [
      { url: "http://fgw.gz.gov.cn/attachment/7/7889/7889006/10458674.xlsx", documentUrl: officialUrl, sheet: "Sheet1", cell: evidenceCell(0), reverseCell: evidenceCell(0, true), sha256: "85bfeac45f393dd3590cdc3f4f029b871e32f194bbe6b6274bc297ae0170790f", applicability: "2025-09-23公布的核定站间票价。" },
      { url: "http://fgw.gz.gov.cn/attachment/8/8125/8125814/11130983.xlsx", documentUrl: "https://fgw.gz.gov.cn/tzgg/ywgg/content/post_11130983.html", sheet: "Sheet1", cell: evidenceCell(1), reverseCell: evidenceCell(1, true), sha256: "67da7c876703552e919284c54cd3d108d2049d9ca097d4a58cd5e0bc12669544", applicability: "2026-12-01公布的后续线网表用于交叉核价，不据此宣称新线已经开通。" },
    ],
  };
}

const providers: ((query: UrbanFareQuery) => UrbanFareQuote | null)[] = [guangzhouQuote];

export function lookupUrbanFare(value: unknown): UrbanFareResult {
  const coverage = structuredClone(urbanFareCoverage);
  if (!isUrbanFareQuery(value)) return { quote: null, reason: "票价请求缺少有效城市、日期或完整路线站序。", coverage };
  for (const provider of providers) {
    const quote = provider(value);
    if (quote) return { quote, reason: limitation, coverage };
  }
  return { quote: null, reason: limitation, coverage };
}

export async function quoteUrbanFare(route: UrbanFareRoute, date: string, signal?: AbortSignal): Promise<UrbanFareQuote | null> {
  signal?.throwIfAborted();
  return lookupUrbanFare({ city: "广州", date, route }).quote;
}
