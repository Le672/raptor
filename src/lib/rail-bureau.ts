import beijingLineOperator from "../data/rail-beijing-subcenter-line-operator.json";
import jinshanLineOperator from "../data/rail-jinshan-line-operator.json";
import railwayPublications from "../data/rail-operator-publications.json";
import railwayServiceAliases from "../data/rail-bureau-service-aliases.json";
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
const guangdongStationCodes = new Map("AHQ:四会 ARQ:三水北 BBA:白云机场北 BDA:白云机场东 BHA:白云湖 BJA:北滘西 CAA:长安 CPQ:岑村 CVA:陈村 CXA:长安西 DFQ:大源 DGA:东莞港 DHA:东环 EGQ:西平西 FEA:飞霞 FHA:福海西 FLA:佛塱 FPQ:常平南 FQQ:常平东 FXA:佛山西 GCA:广州长隆 GCQ:广州大学城 GLA:广州莲花山 GQA:官桥北 GZA:广州白云 HAA:花都 HBA:虎门北 HCA:花城街 HDA:虎门东 HDQ:化龙南 HJA:厚街 HMA:洪梅 HZA:花山镇 IYQ:东城南 JFA:九佛 JGA:江高 KBA:惠州北 KBQ:沥林北 KEA:科韵路 KFQ:龙丰 KHQ:惠环 KKQ:陈江南 KOQ:大朗镇 KPQ:银瓶 KSQ:狮山 KUQ:松山湖北 KZQ:云山 LEA:乐同 LTQ:寮步 LVB:龙塘镇 MIA:麻涌 MTQ:帽峰山 NAQ:云东海 NKQ:小金口 NSQ:狮山北 NUQ:新塘南 NVQ:鼎湖山 PTQ:琶洲 PYA:番禺 QCA:清城 RHQ:大石东 RRQ:道滘 SBA:深圳机场北 SCA:深圳机场 SHQ:深井 SJA:沙井西 SLA:狮岭 SRA:神山 SVA:顺德北 UGQ:龙洞 UWQ:鼎湖东 WDQ:西湖东 WGQ:东莞西 WNA:望牛墩 WWQ:大旺 WZQ:端州 XLA:新龙 YGA:永宁南 YHA:燕湖 YVA:永宁北 YZA:银盏 ZAA:张槎 ZDA:钟落潭东 ZEA:镇龙 ZIA:洲心 ZQA:肇庆 ZRQ:樟木头东 ZTA:中堂 ZUA:竹料".split(" ").map(value => value.split(":") as [string,string]));
const guangdongIntercityStations = new Set(guangdongStationCodes.values());
const recognizedIntercityNumber = /^(?:[CS]4[789]\d{2}|C75(?:13|14|15|62))$/;
export function isGuangdongIntercity(code: string, stops: readonly (string | undefined)[], codes?: readonly (string | undefined)[]): boolean {
  return recognizedIntercityNumber.test(code) && stops.length >= 2 &&
    (!codes || codes.length === stops.length) &&
    stops.every((stop, i) => stop !== undefined && guangdongIntercityStations.has(stop) && (!codes || guangdongStationCodes.get(codes[i] || "") === stop)) &&
    new Set(stops).size >= 2;
}
export function displayRailOperator(official: string | undefined, guangdongIntercity: boolean): string | undefined {
  return guangdongIntercity ? GUANGZHOU_METRO : official;
}
export function bureauFromOperator(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 100) return null;
  const match = value.split("·", 1)[0].trim().replace(/^中国铁路/, "").replace(/集团(?:有限)?公司$/, "").replace(/铁路局$/, "局");
  if (["广州地铁", "广州地铁集团", "广东城际", "广东城际运营公司", "广东城际铁路运营公司", "广东城际铁路运营有限公司"].includes(match)) return GUANGZHOU_METRO;
  if (["港铁", "香港铁路", "香港铁路有限公司", "香港鐵路有限公司", "港鐵", "港铁公司", "MTR"].includes(match)) return MTR_OPERATOR;
  if (["浙江金温铁道开发有限公司","金温铁道"].includes(match)) return "金温铁道";
  if (["威海桃威铁路有限公司","桃威铁路"].includes(match)) return "桃威铁路";
  if (["广铁集团", "广铁", "广州铁路"].includes(match)) return "广州局";
  if (["青藏铁路", "青藏集团", "青藏公司"].includes(match)) return "青藏局";
  if (bureaus.includes(match)) return match + "局";
  return match.endsWith("局") && bureaus.includes(match.slice(0, -1)) ? match : null;
}
export type BureauIdentity = { date: string; code: string; trainNo?: string };
export const OFFICIAL_BUREAU_ENDPOINT = "https://kyfw.12306.cn/wxxcx/wechat/bigScreen/queryTrainBureau";
export const bureauKey = (value: BureauIdentity) => `${value.date}/${value.code}/${value.trainNo ?? ""}`;
export function bureauReferenceKey(value: BureauIdentity) { return `${value.code}/${value.trainNo || ""}`; }
const validCode = /^(?:[A-Z]\d{1,4}[A-Z]?|\d{4})$/;
const validTrainNo = /^[A-Z0-9]{6,24}$/i;
function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const millis = Date.parse(value+"T00:00:00Z");
  return Number.isFinite(millis) && new Date(millis).toISOString().slice(0,10) === value;
}
function validObservationTime(value: unknown, now: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= now && now-value <= 21*86400000;
}
export type OfficialBureauObservation = {
  date: string; queryDate: string; code: string; trainNo: string; bureau: string;
  observedAt: number; rawBureau: string; source:"12306"; endpoint: typeof OFFICIAL_BUREAU_ENDPOINT; bureauCode?: string | null;
};
export type HistoricalBureauReference = { bureau: string; observedAt?: number; evidence: "legacy" | "dated"; queryDate?: string };
export type BureauReferenceRow = [string,string,string,number?,("legacy"|"dated")?,string?];
export type BureauSnapshot = {date:string;eligible:number;confirmed:number;references:BureauReferenceRow[];confirmedByDate?:Record<string,number>;legacy?:number;historical?:number};
export function validateBureauObservation(row: unknown, now=Date.now()): OfficialBureauObservation | undefined {
  if (!row || typeof row !== "object") return;
  const r=row as Partial<OfficialBureauObservation>;
  if (!validDate(r.date) || r.queryDate!==r.date || typeof r.code!=="string" || !validCode.test(r.code)
      || typeof r.trainNo!=="string" || !validTrainNo.test(r.trainNo) || !validObservationTime(r.observedAt,now)
      || r.source!=="12306" || r.endpoint!==OFFICIAL_BUREAU_ENDPOINT || typeof r.rawBureau!=="string") return;
  const bureau = bureauFromOperator(r.bureau);
  if (!bureau || bureauFromOperator(r.rawBureau)!==bureau) return;
  return {...r, bureau} as OfficialBureauObservation;
}
export function buildBureauIndex(input: unknown, now=Date.now()): Map<string, OfficialBureauObservation> {
  const index=new Map<string,OfficialBureauObservation>(), ambiguous=new Set<string>();
  if (!Array.isArray(input) || input.length>150000) return index;
  for (const raw of input) {
    const row=validateBureauObservation(raw,now);
    if (!row) continue;
    const key=bureauKey(row), previous=index.get(key);
    if (ambiguous.has(key)) continue;
    if (previous && previous.bureau!==row.bureau) {index.delete(key); ambiguous.add(key);}
    else if (!previous || previous.observedAt<row.observedAt) index.set(key,row);
  }
  return index;
}
export function buildBureauReferences(input: unknown): Map<string,HistoricalBureauReference> {
  const index=new Map<string,HistoricalBureauReference>(), conflicts=new Set<string>();
  if (!Array.isArray(input) || input.length>150000) return index;
  for (const row of input) {
    if (!Array.isArray(row) || typeof row[0]!=="string" || typeof row[1]!=="string" || !validCode.test(row[0]) || !validTrainNo.test(row[1])) continue;
    const key=`${row[0]}/${row[1]}`,bureau=bureauFromOperator(row[2]),previous=index.get(key);
    if (!bureau || conflicts.has(key)) continue;
    const observedAt=Number.isSafeInteger(row[3]) && row[3]>0 ? row[3] as number:undefined;
    const evidence=row[4]==="dated" && validDate(row[5])?"dated":"legacy";
    const queryDate=evidence==="dated"?row[5] as string:undefined;
    if(previous && previous.observedAt===observedAt && previous.bureau!==bureau) {index.delete(key);conflicts.add(key);}
    else if(!previous || (previous.observedAt??0)<(observedAt??0)) index.set(key,{bureau,observedAt,evidence,queryDate});
  }
  return index;
}
// Stable scheduled services retain the exact-identity reference after the observed roster window.
// Keep temporary/date-limited publications tied to their original observed operating dates.
export function matchesRailwayPublicationDate(row: { dates: readonly string[]; stableIdentity?: boolean }, date: string): boolean {
  if (!validDate(date)) return false;
  return row.dates.includes(date) || (row.stableIdentity===true && row.dates.length>0 && row.dates.every(day=>validDate(day) && day<date));
}
export type BureauRouteStop = readonly [stationCode: string, stationName: string, arrival: number, departure: number];
type AliasCandidate = typeof railwayServiceAliases.rows[number];
const strictAliases = new Map<string,AliasCandidate|null>();
for(const item of railwayServiceAliases.rows){
  const key=bureauKey(item);
  strictAliases.set(key,strictAliases.has(key)?null:item);
}
const documentedLineOperators = [jinshanLineOperator,beijingLineOperator];
function documentedLineIdentity(train:BureauIdentity) {
 if(!validDate(train.date))return undefined;
 const matches=documentedLineOperators.flatMap(source=>train.date>=source.validFrom&&train.date<=source.validThrough?source.rows.filter(row=>row.code===train.code&&row.trainNo===train.trainNo&&row.operator===source.operator&&row.unknownDates.includes(train.date)):[]);
 return matches.length===1?matches[0]:undefined;
}
const timedPublications = new Set(railwayPublications.rows.filter(row=>Array.isArray(row.route)).flatMap(row=>row.dates.map(date=>bureauKey({date,code:row.code,trainNo:row.trainNo}))));
export function requiresBureauAliasRoute(train:BureauIdentity):boolean { return Boolean(strictAliases.get(bureauKey(train)) || documentedLineIdentity(train) || timedPublications.has(bureauKey(train))); }
function exactDocumentedLineOperator(train:BureauIdentity & {from?:string;to?:string;fromCode?:string;toCode?:string;bureauRoute?:readonly BureauRouteStop[]}) {
 const row=documentedLineIdentity(train),route=train.bureauRoute;
 return row && row.evidenceKind==="official-line-operator" && row.notOfficialDuty===true && railBureauCompany(row.operator) && row.from===train.from && row.to===train.to && row.fromCode===train.fromCode && row.toCode===train.toCode && route && route.length===row.route.length && route.every((stop,i)=>stop.length===4&&stop.every((value,j)=>value===row.route[i][j])) ? row : undefined;
}
function sameServiceAlias(
  train:BureauIdentity & {from?:string; to?:string; fromCode?:string;toCode?:string;bureauRoute?:readonly BureauRouteStop[]},
  daily:ReadonlyMap<string,OfficialBureauObservation|string>,
  references:ReadonlyMap<string,HistoricalBureauReference|string>,
):AliasCandidate|undefined {
  const alias=strictAliases.get(bureauKey(train));
  const route=train.bureauRoute;
  if(!alias || alias.source!=="same-service-alias" || alias.notOfficialDuty!==true || !railBureauCompany(alias.bureau)
      || alias.from!==train.from || alias.to!==train.to || alias.fromCode!==train.fromCode || alias.toCode!==train.toCode
      || !route || route.length!==alias.route.length || !route.every((stop,i)=>stop.length===4 && stop.every((value,j)=>value===alias.route[i][j]))) return;
  // The source snapshot independently established that both exact public codes
  // were served by this same trainNo, same date and all-station timed route.
  // Do not carry this dated alias match into unseen snapshots/dates, or infer
  // from a name or number. Recheck its unique donor reference for conflicts.
  if(alias.donors.length!==1)return;
  const donor=alias.donors[0];
  if(donor.source!=="cached-reference" || donor.code===train.code || donor.bureau!==alias.bureau || donor.historical!==alias.bureau)return;
  const identity={date:train.date,code:donor.code,trainNo:train.trainNo};
  const record=references.get(bureauReferenceKey(identity));
  if(!record || typeof record!=="object" || record.bureau!==alias.bureau || !record.observedAt || record.observedAt<donor.observedAt)return;
  const observed=daily.get(bureauKey(identity));
  if(observed && typeof observed==="object"){
    const validated=bureauKey(observed)===bureauKey(identity) && validateBureauObservation(observed,observed.observedAt);
    if(!validated || validated.bureau!==alias.bureau)return;
  }
  return alias;
}
export function resolveNationalRailOperator(
  train: BureauIdentity & { guangdongIntercity?: boolean; from?: string; to?: string; fromCode?: string; toCode?: string; bureauRoute?:readonly BureauRouteStop[] },
  daily: ReadonlyMap<string, OfficialBureauObservation | string>,
  references: ReadonlyMap<string, HistoricalBureauReference | string>,
  mtrScheduled = false,
) {
  const stored=daily.get(bureauKey(train));
  const proof=typeof stored==="object" && bureauKey(stored)===bureauKey(train) ? validateBureauObservation(stored, stored.observedAt) : undefined;
  const official=proof?.bureau;
  const record=references.get(bureauReferenceKey(train));
  const reference=typeof record==="string"?{bureau:record,evidence:"legacy" as const}:record;
  const independent=mtrScheduled ? MTR_OPERATOR : train.guangdongIntercity ? GUANGZHOU_METRO : undefined;
  // Publication evidence preserves its original dates and is never an official dated query.
  // A stable reference can survive a roster rollover only on the same exact train and complete route.
  const matched = railwayPublications.rows.filter(row => row.source === "railway-operator-publication"
    && row.code===train.code && row.trainNo===train.trainNo && matchesRailwayPublicationDate(row,train.date)
    && row.fromCode===train.fromCode && row.toCode===train.toCode && row.from===train.from && row.to===train.to
    && (!row.route || Boolean(row.dates.includes(train.date) && train.bureauRoute && train.bureauRoute.length===row.route.length && train.bureauRoute.every((stop,i)=>stop.length===4&&stop.every((value,j)=>value===row.route![i][j])))));
  const publication=matched.length===1?matched[0]:undefined;
  const alias=independent||official||reference||publication?undefined:sameServiceAlias(train,daily,references);
  const lineOperator=independent||official||reference||publication||alias?undefined:exactDocumentedLineOperator(train);
  return {
    publication,alias,lineOperator,
    official, officialRawBureau:proof?.rawBureau, officialObservedAt:proof?.observedAt, officialQueryDate:proof?.queryDate,
    historical:reference?.bureau, historicalObservedAt:reference?.observedAt, historicalEvidence:reference?.evidence, historicalQueryDate:reference?.queryDate,
    operator:independent??official??reference?.bureau??publication?.bureau??alias?.bureau??lineOperator?.operator,
    operatorEvidence:independent?"independent-schedule" as const:official?"official-dated" as const:reference?"cached-reference" as const:publication?"railway-operator-publication" as const:alias?"same-service-alias" as const:lineOperator?"official-line-operator" as const:undefined,
  };
}

export function historicalBureauSource(value: Pick<ReturnType<typeof resolveNationalRailOperator>,"historicalEvidence"|"historicalQueryDate"|"historicalObservedAt">): string {
 const observed=value.historicalObservedAt && Number.isFinite(value.historicalObservedAt)
   ? new Date(value.historicalObservedAt+8*3600000).toISOString().slice(0,10):undefined;
 const source=value.historicalEvidence==="dated" && value.historicalQueryDate ? `12306历史开行日 ${value.historicalQueryDate}`:"原始来源未记录";
 return [source,observed?`记录于 ${observed}`:"记录日期未记录","非当日实查"].join(" · ");
}
