import { exactAmount, officialText } from "./free-urban-fare";

export function parseFareCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (character === '"') {
      if (quoted && text[index + 1] === '"') { cell += '"'; index++; } else quoted = !quoted;
    } else if (!quoted && (character === "," || character === "\n")) {
      row.push(cell.replace(/\r$/, "")); cell = "";
      if (character === "\n") { rows.push(row); row = []; }
    } else cell += character;
  }
  if (quoted) throw new Error("官方CSV格式不完整");
  if (cell || row.length) { row.push(cell.replace(/\r$/, "")); rows.push(row); }
  return rows;
}
const variants: Record<string, string> = { 環: "环", 鐘: "钟", 紅: "红", 龍: "龙", 門: "门", 灣: "湾", 東: "东", 馬: "马", 鞍: "鞍", 頭: "头", 鑽: "钻", 國: "国", 機: "机", 場: "场", 車: "车", 長: "长", 鐵: "铁", 觀: "观", 廟: "庙", 顯: "显", 恆: "恒", 烏: "乌", 橋: "桥", 豐: "丰", 樂: "乐", 華: "华", 葉: "叶", 廣: "广", 禮: "礼", 魚: "鱼", 鰂: "鲗", 圍: "围", 麗: "丽", 葵: "葵", 荔: "荔", 興: "兴", 屯: "屯", 軍: "军", 蓮: "莲", 勵: "励", 博: "博", 覽: "览", 會: "会", 展: "展", 運: "运", 動: "动", 嶺: "岭", 譚: "谭", 寶: "宝", 圖: "图", 學: "学", 羅: "罗", 邊: "边", 油: "油", 軒: "轩" };
const normal = (value: string) => value.trim().replace(/站$/, "").replace(/[\s]/g, "").replace(/[\u3400-\u9fff]/g, character => variants[character] || character);
const caches = new WeakMap<typeof fetch, Map<string, { until: number; rows: string[][] }>>();
async function table(file: string, fetcher: typeof fetch) {
  let cache = caches.get(fetcher);
  if (!cache) { cache = new Map(); caches.set(fetcher, cache); }
  const previous = cache.get(file);
  if (previous && previous.until > Date.now()) return previous.rows;
  const rows = parseFareCsv(await officialText(new URL(`https://opendata.mtr.com.hk/data/${file}`), fetcher, "https://www.mtr.com.hk/"));
  if (rows.length < 2 || rows.length > 30000) throw new Error("港铁票价数据不完整");
  cache.set(file, { until: Date.now() + 6 * 3600000, rows });
  return rows;
}
export async function mtrFare(from: string, to: string, airport: boolean, fetcher: typeof fetch = fetch) {
  const stations = await table("mtr_lines_and_stations.csv", fetcher), header = stations[0];
  const ids = (name: string) => [...new Set(stations.slice(1).filter(row => normal(row[header.indexOf("Chinese Name")] || "") === normal(name)).map(row => row[header.indexOf("Station ID")]).filter(Boolean))];
  const origins = ids(from), destinations = ids(to);
  if (origins.length !== 1 || destinations.length !== 1 || origins[0] === destinations[0]) return null;
  const file = airport ? "airport_express_fares.csv" : "mtr_lines_fares.csv", fares = await table(file, fetcher), fields = fares[0];
  const sourceIndex = fields.indexOf(airport ? "ST_FROM_ID" : "SRC_STATION_ID"), destinationIndex = fields.indexOf(airport ? "ST_TO_ID" : "DEST_STATION_ID"), amountIndex = fields.indexOf("SINGLE_ADT_FARE");
  if ([sourceIndex, destinationIndex, amountIndex].some(index => index < 0)) return null;
  const matches = fares.slice(1).filter(row => row[sourceIndex] === origins[0] && row[destinationIndex] === destinations[0]);
  const prices = matches.map(row => exactAmount(row[amountIndex]));
  return prices.length && prices.every(price => price != null && price === prices[0]) ? { amount: prices[0]!, currency: "HKD" as const, source: "港铁官方开放数据 · 成人单程票", url: `https://opendata.mtr.com.hk/data/${file}` } : null;
}
