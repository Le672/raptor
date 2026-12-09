import { build } from "esbuild";
import { readFile } from "node:fs/promises";

await build({ entryPoints: ["functions/_lib/free-urban-fare.ts"], outfile: ".wrangler/free-fare-check.mjs", bundle: true, platform: "node", format: "esm", logLevel: "silent" });
const { quoteFreeUrbanFare } = await import("../.wrangler/free-fare-check.mjs");
const endpoint = process.argv[2];
if (endpoint && endpoint !== "https://cr.yukino.bond/api/urban-fare") throw new Error("Unsupported verification endpoint");
const index = JSON.parse(await readFile("functions/_data/urban-station-ids.json", "utf8"));
const suzhou = index.networks.find(network => network.city === "苏州");
const suzhouDestination = Object.entries(suzhou.codes).find(([, codes]) => codes.includes("0640"))?.[0];
const date = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
const samples = [
  ["北京", "北京南站", "北京西站", 4], ["上海", "虹桥火车站", "上海火车站", 7],
  ["深圳", "罗湖", "国贸", 2], ["苏州", "白荡北", suzhouDestination, 3],
  ["成都", "天府广场", "骡马市", 2], ["重庆", "较场口", "小什字", 2],
  ["福州", "南门兜", "三叉街", 3], ["杭州", "武林广场", "龙翔桥", 2],
  ["青岛", "青岛站", "青岛北站", 4], ["武汉", "循礼门", "江汉路", 2],
  ["兰州", "陈官营", "奥体中心", 2], ["厦门", "安兜", "坂尚", 2],
  ["香港", "中环", "金钟", 5],
];
let failed = 0;
for (const [city, from, to, expected] of samples) {
  const query = { city, date, route: { id: `live/${city}/${from}/${to}`, rides: [{ lineId: "live", line: "官方样本", mode: "subway", from, to, stops: [from, to] }] } };
  const result = endpoint ? await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(query), signal: AbortSignal.timeout(45000) }).then(response => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.json(); }) : await quoteFreeUrbanFare(query);
  const matched = result.quote?.amount === expected;
  console.log(JSON.stringify({ city, from, to, expected, amount: result.quote?.amount, currency: result.quote?.currency, matched, source: result.quote?.source, reason: result.reason }));
  if (!matched) failed++;
}
if (failed) process.exitCode = 1;
