import { distanceKm, TRAIN_CODE, isJourneyDate } from "./train-position";
import type { DelayReport, TrainJourney, RailwayMapData } from "./train-position";
import { parseOfficialJourney } from "./rail-official";
import type { OfficialTimetable } from "./rail-official";
import { railApiUrl, readRailResponse, requestRailData } from "./rail-api";
import { loadTrainEquipment } from "./rail-equipment";
import { mtrLiveryModel } from "./mtr-vibrant";
import { verifiedStationCoordinates } from "./rail-station-coordinates";
import { loadCachedRailway } from "./rail-network";

import { loadNationalPositionData, nationalJourneyRailway, nationalJourneyStations } from "./rail-national-position";
type FetchedPayload = { payload: unknown; checkedAt: number };
const cache = new Map<string, { until: number; value: unknown }>();
const pending = new Map<string, Promise<FetchedPayload>>();
async function request(url: string, ttl: number, official = false): Promise<FetchedPayload> {
  const key = url, cached = cache.get(key);
  if (cached && cached.until > Date.now()) return cached.value as FetchedPayload;
  if (pending.has(key)) return pending.get(key)!;
  const promise = (async () => {
    type Payload = { source?: string; success?: boolean; error?: string; checkedAt?: number };
    const value = official ? await requestRailData<Payload>(new URL(url, "https://www.yukino.bond").searchParams) :
      await readRailResponse<Payload>(await fetch(url, { signal: AbortSignal.timeout(12000) }));
    if (official ? value?.source !== "12306" : value?.success !== true) throw new Error(value?.error || (official ? "12306 暂未返回可用资料，请稍后重试或前往官网查询" : "铁路坐标资料暂不可用"));
    if (cache.size >= 80) cache.delete(cache.keys().next().value!);
    const fetched = { payload: value, checkedAt: official && typeof value.checkedAt === "number" ? value.checkedAt : Date.now() };
    cache.set(key, { until: fetched.checkedAt + ttl, value: fetched });
    return fetched;
  })();
  pending.set(key, promise);
  try { return await promise; } finally { pending.delete(key); }
}
export async function loadJourney(train: string, date: string): Promise<TrainJourney> {
  if (!TRAIN_CODE.test(train) || !isJourneyDate(date)) throw new Error("请填写有效车次和始发日期");
  const fetched = await request(railApiUrl(new URLSearchParams({ mode: "journey", train, date })), 15 * 60000, true);
  return parseOfficialJourney(fetched.payload as OfficialTimetable, train, date, fetched.checkedAt);
}
export async function loadDelays(train: string, date: string): Promise<DelayReport> {
  if (!TRAIN_CODE.test(train) || !isJourneyDate(date)) throw new Error("请填写有效车次和始发日期");
  // Cached timestamps are retained; reading cache does not make an old report fresh.
  const fetched = await request(railApiUrl(new URLSearchParams({ mode: "delays", train, date })), 55000, true);
  const report = fetched.payload as DelayReport;
  if (!Array.isArray(report.rows)) throw new Error("12306 正晚点资料暂不可用");
  return { ...report, checkedAt: fetched.checkedAt };
}
export async function loadJourneyEquipment(journey: TrainJourney) {
  const equipment = await loadTrainEquipment(journey.train, journey.date);
  const trainsetModel = mtrLiveryModel({ code: journey.train, trainsetModel: equipment?.model ?? journey.model, trainsetOwner: equipment?.owner ?? journey.owner, trainsetNumber: equipment.number },
    { date: journey.date, fromCode: journey.stops[0].telecode, toCode: journey.stops.at(-1)?.telecode });
  return { model: trainsetModel, owner: equipment.owner, operator: equipment.operator, modelSource: equipment.model ? equipment.source : null,
    modelScope: equipment.model ? equipment.scope : "reference" as const, modelDate: equipment.date, modelNumber: equipment.number,
    modelCheckedAt: equipment.checkedAt, modelHistory: equipment.history };
}
export async function loadRailway(journey:TrainJourney):Promise<RailwayMapData>{
 let stations:RailwayMapData["stations"]|null=null;
 try {const data=await loadNationalPositionData(),matched=nationalJourneyRailway(data,journey);if(matched)return matched;stations=nationalJourneyStations(data,journey);}catch{}
 if(!stations)stations=await verifiedStationCoordinates(journey);
 if(stations.every(Boolean)&&journey.stops.every(stop=>Boolean(stop.telecode))){
  try{const cached=await loadCachedRailway(journey);
   if(cached?.route&&cached.coordinateSystem==="WGS84"&&cached.stations.length===stations.length&&cached.stations.every((point,i)=>point&&distanceKm(point,stations![i]!)<=.35)&&cached.route.stops.length===stations.length&&cached.route.stops.every((point,i)=>distanceKm(point,stations![i]!)<=1.0))return {...cached,stations,warning:"未匹配此始发日的完整全国时刻表；线路由独立核对车站锚点与当前真实铁路网推定，非实时定位。"};
  }catch{}
 }
 return {route:null,stations,coordinateSystem:"WGS84",warning:"此始发日车次与全国停站时刻表未能精确匹配，完整铁路线路暂不可用。仅显示已核实站码的车站；运行区间无可信径路时不显示列车位置，GPS 设备定位仍可用。"};
}
