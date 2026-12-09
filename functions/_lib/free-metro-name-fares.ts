import { exactAmount, officialJson } from "./free-urban-fare";

type ObjectValue = Record<string, unknown>;
type Protocol = {
  url: string;
  referer: string;
  source: string;
  encoding: "query" | "form" | "json";
  params: (from: string, to: string) => Record<string, string | number>;
};

const protocols: Record<string, Protocol> = {
  成都: {
    url: "https://www.chengdurail.com/system/resource/cddt/getTravel.jsp",
    referer: "https://www.chengdurail.com/xccxjgy.jsp?urltype=tree.TreeTempUrl&wbtreeid=2142",
    source: "成都轨道交通官方票价查询", encoding: "form",
    params: (from, to) => ({ startStation: from, endStation: to }),
  },
  重庆: {
    url: "https://www.cqmetro.cn/Front/html/TakeLine!queryYsTakeLine.action",
    referer: "https://www.cqmetro.cn/xcgh/", source: "重庆轨道交通官方票价查询", encoding: "query",
    params: (from, to) => ({ "entity.startStaName": from, "entity.endStaName": to }),
  },
  福州: {
    url: "https://www.fzmtr.com/api/system/way/list",
    referer: "https://www.fzmtr.com/services/routeQuery", source: "福州地铁官方票价查询", encoding: "query",
    params: (from, to) => ({ startStation: from, endStation: to, pageNum: "1", pageSize: "10" }),
  },
  杭州: {
    url: "https://www.hzmetro.com/api/operation/fare",
    referer: "https://www.hzmetro.com/", source: "杭州地铁官方票价查询", encoding: "form",
    params: (from, to) => ({ startStationName: from, endStationName: to }),
  },
  青岛: {
    url: "https://www.qd-metro.com/data/execute.php",
    referer: "https://www.qd-metro.com/", source: "青岛地铁官方票价查询", encoding: "form",
    params: (from, to) => ({ act: "pjSearch", sfz: from, zdz: to }),
  },
  武汉: {
    url: "https://advh5.whrtmpay.com/lmap/route",
    referer: "https://www.wuhanrt.com/", source: "武汉地铁官方票价查询", encoding: "json",
    params: (from, to) => ({ startStationName: from, endStationName: to, jsVersion: 3 }),
  },
};

const object = (value: unknown): value is ObjectValue => !!value && typeof value === "object" && !Array.isArray(value);

function positiveAmount(value: unknown): number | null {
  const amount = exactAmount(value);
  return amount != null && amount > 0 ? amount : null;
}

function consistentAmount(rows: unknown, read: (row: unknown) => number | null): number | null {
  if (!Array.isArray(rows) || !rows.length) return null;
  const prices = rows.map(read);
  return prices.every(price => price != null && price === prices[0]) ? prices[0] : null;
}

function namedPrice(row: unknown, fromKey: string, toKey: string, from: string, to: string): number | null {
  return object(row) && row[fromKey] === from && row[toKey] === to ? positiveAmount(row.price) : null;
}

function wuhanPrice(row: unknown, from: string, to: string): number | null {
  if (!object(row) || !Array.isArray(row.segmentBoList) || !row.segmentBoList.length) return null;
  let previousEnd = from;
  for (const segment of row.segmentBoList) {
    if (!object(segment) || segment.startname !== previousEnd || typeof segment.endname !== "string" || !segment.endname) return null;
    previousEnd = segment.endname;
  }
  return previousEnd === to ? positiveAmount(row.amount) : null;
}

function responseAmount(city: string, data: unknown, from: string, to: string): number | null {
  if (city === "青岛") {
    return typeof data === "string" && /^(\d+)\|票价$/.test(data) ? positiveAmount(data.split("|")[0]) : null;
  }
  if (!object(data)) return null;
  if (city === "成都" && data.code === 0) {
    return consistentAmount(data.data, row => namedPrice(row, "actStation", "endStation", from, to));
  }
  if (city === "重庆" && data.success === true) {
    return consistentAmount(data.result, row => namedPrice(row, "startStaName", "endStaName", from, to));
  }
  if (city === "福州" && data.code === 200 && object(data.data)) {
    const allRows = data.data.rows;
    if (data.data.total !== undefined) {
      const total = exactAmount(data.data.total);
      if (total == null || !Number.isInteger(total) || !Array.isArray(allRows) || total !== allRows.length) return null;
    }
    const rows = Array.isArray(allRows) ? allRows.filter(row => !object(row) || row.isFast === undefined || String(row.isFast) === "0") : allRows;
    return consistentAmount(rows, row => namedPrice(row, "startStation", "endStation", from, to));
  }
  if (city === "杭州" && data.code === 0 && data.ok === true) {
    if ("startStationName" in data && data.startStationName !== from || "endStationName" in data && data.endStationName !== to) return null;
    return positiveAmount(data.data);
  }
  if (city === "武汉" && data.success === true && data.rtCode === "0000" && object(data.rtData)) {
    return consistentAmount(data.rtData.buslist, row => wuhanPrice(row, from, to));
  }
  return null;
}

export async function quoteNamedMetroFare(city: string, from: string, to: string, fetcher: typeof fetch = fetch): Promise<{ amount: number; source: string; url: string } | null> {
  if (typeof city !== "string" || typeof from !== "string" || typeof to !== "string") return null;
  const cityName = city.trim().replace(/市$/, "");
  const origin = from.trim(), destination = to.trim();
  if (!Object.prototype.hasOwnProperty.call(protocols, cityName) || !origin || !destination || origin === destination) return null;
  const protocol = protocols[cityName];
  const url = new URL(protocol.url);
  const params = protocol.params(origin, destination);
  const encoded = new URLSearchParams(Object.entries(params).map(([key, value]) => [key, String(value)]));
  const init: RequestInit = {};
  if (protocol.encoding === "query") {
    url.search = encoded.toString();
  } else {
    init.method = "POST";
    init.headers = { "Content-Type": protocol.encoding === "json" ? "application/json" : "application/x-www-form-urlencoded" };
    if (cityName === "青岛") init.headers.Origin = "https://www.qd-metro.com";
    init.body = protocol.encoding === "json" ? JSON.stringify(params) : encoded.toString();
  }
  try {
    const data = await officialJson(url, fetcher, protocol.referer, init);
    const amount = responseAmount(cityName, data, origin, destination);
    return amount == null ? null : { amount, source: protocol.source, url: url.href };
  } catch {
    return null;
  }
}
