const bureaus = ["哈尔滨","沈阳","北京","太原","呼和浩特","郑州","武汉","西安","济南","上海","南昌","广州","南宁","成都","昆明","兰州","乌鲁木齐","青藏"];
// Registered names in the national railway group's list of subsidiaries:
// https://rczp.china-railway.com.cn/
const bureauCompanies: ReadonlyMap<string, string> = new Map(bureaus.map(name => [
  name + "局", name === "青藏" ? "中国铁路青藏集团有限公司" : `中国铁路${name}局集团有限公司`,
]));

export function railBureauCompany(operator: string): string | undefined {
  return bureauCompanies.get(operator);
}

export const GUANGZHOU_METRO = "广州地铁";
export const MTR_OPERATOR = "港铁";
export const RAIL_OPERATOR_FILTERS: readonly string[] = Object.freeze([...bureauCompanies.keys(), GUANGZHOU_METRO, MTR_OPERATOR]);

// Guangdong Intercity's six operating lines, corroborated by the published
// Guangzhou Metro diagram/roster. Never infer from a city, a prefix alone,
// a single shared station or the originating railway bureau.
// https://gzw.gz.gov.cn/qy/qydt/content/post_10911971.html
// https://www.gzmtr.com/ygwm/xwzx/gsxw/202610/t20261008_87270.html
const guangdongIntercityStations = new Set((
  "三水北 东城南 东环 东莞港 东莞西 中堂 乐同 九佛 云东海 云山 佛塱 佛山西 化龙南 北滘西 厚街 四会 大旺 大朗镇 大源 大石东 官桥北 寮步 小金口 岑村 常平东 常平南 帽峰山 广州大学城 广州白云 广州莲花山 广州长隆 张槎 惠州北 惠环 新塘南 新龙 望牛墩 松山湖北 樟木头东 永宁北 永宁南 江高 沙井西 沥林北 洪梅 洲心 深井 深圳机场 深圳机场北 清城 燕湖 狮山 狮山北 狮岭 琶洲 番禺 白云机场东 白云机场北 白云湖 神山 福海西 科韵路 端州 竹料 肇庆 花城街 花山镇 花都 虎门东 虎门北 西平西 西湖东 道滘 钟落潭东 银瓶 银盏 镇龙 长安 长安西 陈村 陈江南 顺德北 飞霞 麻涌 鼎湖东 鼎湖山 龙丰 龙塘镇 龙洞"
).split(" "));
const recognizedIntercityNumber = /^(?:[CS]4[789]\d{2}|C75(?:13|14|15|62))$/;
export function isGuangdongIntercity(code: string, stops: readonly (string | undefined)[]): boolean {
  return recognizedIntercityNumber.test(code) && stops.length >= 2 &&
    stops.every(stop => stop !== undefined && guangdongIntercityStations.has(stop)) &&
    new Set(stops).size >= 2;
}

export function displayRailOperator(official: string | undefined, guangdongIntercity: boolean): string | undefined {
  return guangdongIntercity && (!official || official === "广州局") ? GUANGZHOU_METRO : official;
}

export function bureauFromOperator(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 100) return null;
  const match = value.split("·", 1)[0].trim().replace(/^中国铁路/, "").replace(/集团(?:有限)?公司$/, "").replace(/铁路局$/, "局");
  if (["广州地铁", "广州地铁集团", "广东城际", "广东城际运营公司", "广东城际铁路运营公司", "广东城际铁路运营有限公司"].includes(match)) return GUANGZHOU_METRO;
  if (["广铁集团", "广铁", "广州铁路"].includes(match)) return "广州局";
  if (["青藏铁路", "青藏集团", "青藏公司"].includes(match)) return "青藏局";
  return match.endsWith("局") && bureaus.includes(match.slice(0, -1)) ? match : null;
}
export type BureauIdentity = { date: string; code: string; trainNo?: string };
export const bureauKey = (value: BureauIdentity) => `${value.date}/${value.code}/${value.trainNo ?? ""}`;
export function buildBureauIndex(input: unknown): Map<string, string> {
  const index = new Map<string, string>(), ambiguous = new Set<string>();
  if (!Array.isArray(input) || input.length > 30000) return index;
  for (const row of input) {
    if (!row || typeof row.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(row.date)
      || typeof row.code !== "string" || !/^(?:[A-Z]?\d{1,5}|[A-Z]\d{1,4}[A-Z])$/.test(row.code)
      || typeof row.trainNo !== "string" || !/^[A-Z0-9]{6,24}$/i.test(row.trainNo)) continue;
    const bureau = bureauFromOperator(row.bureau), key = bureauKey(row);
    if (!bureau || ambiguous.has(key)) continue;
    if (index.has(key) && index.get(key) !== bureau) { index.delete(key); ambiguous.add(key); }
    else index.set(key, bureau);
  }
  return index;
}

export type BureauSnapshot = { date: string; eligible: number; confirmed: number; references: [string, string, string][] };
export function bureauReferenceKey(value: BureauIdentity) { return `${value.code}/${value.trainNo || ""}`; }
export function buildBureauReferences(input: unknown) {
  const index = new Map<string, string>(), conflicts = new Set<string>();
  if (!Array.isArray(input) || input.length > 25000) return index;
  for (const row of input) {
    if (!Array.isArray(row) || typeof row[0] !== "string" || typeof row[1] !== "string" ||
        !/^(?:[A-Z]\d{1,4}[A-Z]?|\d{4})$/.test(row[0]) || !/^[A-Z0-9]{6,24}$/i.test(row[1])) continue;
    const key = `${row[0]}/${row[1]}`, bureau = bureauFromOperator(row[2]);
    if (!bureau || conflicts.has(key)) continue;
    if (index.has(key) && index.get(key) !== bureau) { index.delete(key); conflicts.add(key); }
    else index.set(key, bureau);
  }
  return index;
}

export function resolveNationalRailOperator(
  train: BureauIdentity & { guangdongIntercity?: boolean },
  daily: ReadonlyMap<string, string>,
  references: ReadonlyMap<string, string>,
  mtrScheduled = false,
) {
  const official = daily.get(bureauKey(train)) ?? references.get(bureauReferenceKey(train));
  return { official, operator: mtrScheduled ? MTR_OPERATOR : displayRailOperator(official, train.guangdongIntercity === true) };
}
