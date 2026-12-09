import type { UrbanRoute } from "../../src/lib/urban-rail-types";

export const macauFareEvidence = {
  checkedAt: "2026-12-09",
  validFrom: "2026-12-09",
  validThrough: "2026-12-24",
  fareUrl: "https://www.mlm.com.mo/tc/general_ticket.html",
  routeUrl: "https://www.mlm.com.mo/tc/route.html",
  termsUrl: "https://www.mlm.com.mo/tc/notice_ticketing.html",
  ticket: "年满12岁一般单程票（基本票价），非轻轨通、澳门通或特惠票",
  stationCountRule: "普通相邻区间计一站；妈阁—海洋、莲花—横琴各额外加一站；仅旅程起终点含石排湾或协和医院时计入协和医院，否则途经协和医院不计站。",
  scope: "氹仔线13站、石排湾线2站、横琴线2站，合并换乘站后15站；在同一轻轨旅程内按规则统一计站，不逐线另收一张票。",
  limitation: "当前公布票价快照，未来日期不是锁定票价或运营保证；仅覆盖轻轨至横琴站，不含过关后内地城轨、公交或其他接续；不含出闸重购、超时费及补票，付费区停留应不超过60分钟；东线仍建设中，未知新线、新站或不完整站序拒绝报价。",
} as const;

const lineOrders: Record<string, readonly string[]> = {
  氹仔线: ["妈阁", "海洋", "马会", "运动场", "排角", "路氹西", "莲花", "协和医院", "东亚运", "路氹东", "科大", "机场", "氹仔码头"],
  石排湾线: ["协和医院", "石排湾"],
  横琴线: ["莲花", "横琴"],
};
const stations = new Set(Object.values(lineOrders).flat());
const variants: Record<string, string> = {
  媽: "妈", 閣: "阁", 馬: "马", 會: "会", 運: "运", 動: "动", 場: "场", 蓮: "莲",
  協: "协", 醫: "医", 東: "东", 亞: "亚", 機: "机", 碼: "码", 頭: "头", 灣: "湾",
  橫: "横", 線: "线", 凼: "氹",
};
const operators = new Set([
  "澳門輕軌股份有限公司", "澳门轻轨股份有限公司", "澳門輕軌", "澳门轻轨",
  "港鐵軌道營運（澳門）", "港铁轨道营运（澳门）",
]);
const normalize = (value: string) => value.replace(/\s/g, "").replace(/[媽閣馬會運動場蓮協醫東亞機碼頭灣橫線凼]/g, character => variants[character]);

function stationKey(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 100) return null;
  const key = normalize(value.trim().replace(/站$/, ""));
  return stations.has(key) ? key : null;
}

function lineKey(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 300) return null;
  const key = normalize(value.trim().replace(/(?:（[^（）]*）|\([^()]*\))$/, ""));
  return Object.prototype.hasOwnProperty.call(lineOrders, key) ? key : null;
}

function validDate(value: string): boolean {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value && value >= macauFareEvidence.validFrom && value <= macauFareEvidence.validThrough;
}

export function quoteMacauFare(route: Pick<UrbanRoute, "rides">, date: string): { amount: number; currency: "MOP"; source: string; url: string } | null {
  if (!validDate(date) || !route || typeof route !== "object" || !Array.isArray(route.rides) || !route.rides.length || route.rides.length > 20) return null;
  const path: string[] = [];
  const visited = new Set<string>();
  for (const ride of route.rides) {
    if (!ride || typeof ride !== "object" || ride.mode !== "light_rail" || ride.operator != null && !operators.has(ride.operator)) return null;
    const line = lineKey(ride.line);
    if (!line || !Array.isArray(ride.stops) || ride.stops.length < 2 || ride.stops.length > 15) return null;
    const names = ride.stops.map(stationKey);
    const from = stationKey(ride.from), to = stationKey(ride.to);
    if (!from || !to || from === to || names.some(name => name === null) || names[0] !== from || names[names.length - 1] !== to) return null;
    const order = lineOrders[line];
    const startIndex = order.indexOf(from), endIndex = order.indexOf(to);
    const direction = endIndex > startIndex ? 1 : -1;
    if (startIndex < 0 || endIndex < 0 || names.length !== Math.abs(endIndex - startIndex) + 1 || names.some((name, index) => name !== order[startIndex + direction * index])) return null;
    if (path.length && path[path.length - 1] !== from) return null;
    for (const name of names.slice(path.length ? 1 : 0)) {
      if (visited.has(name)) return null;
      visited.add(name);
      path.push(name);
    }
  }
  let stationCount = path.length - 1;
  for (let index = 1; index < path.length; index++) {
    const pair = [path[index - 1], path[index]].sort().join("|");
    if (pair === ["妈阁", "海洋"].sort().join("|") || pair === ["莲花", "横琴"].sort().join("|")) stationCount++;
  }
  const specialEndpoints = new Set(["协和医院", "石排湾"]);
  if (path.includes("协和医院") && !specialEndpoints.has(path[0]) && !specialEndpoints.has(path[path.length - 1])) stationCount--;
  if (stationCount < 1 || stationCount > 12) return null;
  const amount = stationCount <= 3 ? 6 : stationCount <= 6 ? 8 : stationCount <= 9 ? 10 : 12;
  return {
    amount, currency: "MOP", source: "澳门轻轨官方 · 成人普通单程票基本票价（2026-12-09核对，当前公布票价，非实时报价）",
    url: macauFareEvidence.fareUrl,
  };
}
