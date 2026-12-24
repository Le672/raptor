import dualHaltEvidence from "../data/rail-station-passenger-halt-evidence.json";
import stationGradeAliases from "../data/rail-station-grade-aliases.json";
import knownGrades from "../data/rail-station-grades.json";
import referenceGrades from "../data/rail-station-grade-references.json";
import stationStatuses from "../data/rail-station-grade-status.json";
import type { NationalStation, NationalTimetable } from "./rail-national";

export const railwayGradeLabels = ["特等站", "一等站", "二等站", "三等站", "四等站", "五等站"] as const;
export const stationGradeStatusLabels = {
  "undetermined-reference": "明确未定等 · 公开资料参考",
  "passenger-halt-reference": "旅客乘降所 · 公开资料参考",
  "guangdong-intercity-grade-unpublished": "广东城际 · 站等未公开",
  "mtr-grade-unpublished": "港铁 · 站等未公开",
} as const;
export type StationGradeStatus = keyof typeof stationGradeStatusLabels;
export type StationDisplay = "daily30" | "daily100" | "all" | "hidden" | "grade-unknown" | `grade-${number}` | `grade-status-${StationGradeStatus}`;
type LocatedGrade = { name: string; grade: number; source: string; reference: boolean };

// A bundled, citation-bearing snapshot, not a client lookup or a traffic estimate.
const identity = (code: string, name: string) => code + "/" + name;
const grades = new Map<string, LocatedGrade>();
const conflicts = new Set<string>();
// In addition to immutable Wikipedia revisions, explicitly sourced historical media reports remain references, not certified grades.
const publicGradeReferenceUrls = new Set([
  "https://news.ifeng.com/c/8RMBTorRpSJ",
  "https://news.bandao.cn/a/179671.html",
  "https://www.thepaper.cn/newsDetail_forward_17442229",
  "https://news.cnnb.com.cn/system/2013/11/10/007898941.shtml",
  "https://www.kunming.cn/news/c/2021-12-07/13416517.shtml",
  "https://www.cqcs.gov.cn/bm/qjtj_75259/zwgk_73772/zfxxgkml_bm2/ggqsydw_433588/202312/t20231205_12653411.html",
  "https://www.xinhuanet.com/politics/2018-07/01/c_1123062898.htm",
  "https://zixun.kunming.cn/c/5970911.shtml",
  "https://www.cnr.cn/sxpd/dqzs/20210922/t20210922_525610179.shtml",
  "https://k.sina.com.cn/article_7037010881_1a37043c102001rkkk.html",
  "https://shandong-chorography.org/database/c2/section/6/article/245/",
  "https://www.sohu.com/a/382134315_118392",
  "https://www.ycfl.gov.cn/flxrmzf/c101476/202402/342086/files/%E4%B8%B0%E6%9E%97%E5%8E%BF-%E5%9B%BD%E5%9C%9F%E7%A9%BA%E9%97%B4%E6%80%BB%E4%BD%93%E8%A7%84%E5%88%92%EF%BC%88%E6%96%87%E6%9C%AC%EF%BC%89%281%29.pdf#page=93",
  "https://www.yingkou.gov.cn/govxxgk/zfb/2017-08-29/d4be5b22-1c0b-4415-9c79-65c5c291663a.html",
  "https://zh.wikipedia.org/wiki/%E5%B0%8F%E5%B8%82%E7%AB%99_%28%E6%BA%AA%E7%94%B0%E7%BA%BF%29",

  "https://m.voc.com.cn/xhn/news/202310/18775123.html",
  "https://www.yyx.gov.cn/37586/38026/38497/content_2097829.html",

  "https://k.sina.cn/article_3994494943_ee1727df001012p74.html?from=news",
  "https://www.huiruisoft.com/train/station/52117.html",
  "https://www.zdtl.net/national-station-detail.php?id=43",
  "https://www.gaotie.com.cn/chezhan/hetianzhan.html",
  "https://k.sina.com.cn/article_3994494943_ee1727df00100r886.html",
  "https://k.sina.cn/article_3994494943_ee1727df00100rd6t.html?from=news",

  "https://shandong-chorography.org/database/b8/section/3/article/88/",
  "https://ah.people.com.cn/BIG5/n2/2020/1213/c227142-34471238.html",

  "https://qnzs.youth.cn/tsxq/202402/t20240221_15087808.htm",
  "https://m.thepaper.cn/baijiahao_5245809",
  "https://hznews.hangzhou.com.cn/chengshi/content/2012-09/06/content_4370950_2.htm",

  "https://www.sofocn.com/index.php?s=%2FIndex%2FnewsDetail%2Fid%2F1269.html",
  "https://zj.people.com.cn/BIG5/n2/2025/1029/c228592-41395115.html",

  "https://mjt.dushiquan.net/train/station/782/",
  "https://www.qa114.com/mobile/content/article/detail?categoryName=original&id=53287",
  "https://jt.dushiquan.net/train/station/169/",
  "https://train.hao86.com/%E5%85%B4%E9%9A%86%E5%8E%BF%E8%A5%BF/",
  "https://www.ndjsjt.com/index/Index/image_detail/id/2167.html",
  "https://bkso.baidu.com/item/%E5%B7%B4%E6%A5%9A%E7%AB%99/7922815?fromModule=lemma_inlink",
  "https://mjt.dushiquan.net/train/station/61/",
  "https://sj.scpo.cn/detail/196325",
  "https://tool.huiruisoft.com/train/station/40486.html",
  "https://jt.dushiquan.net/train/station/3590/",
  "https://mjt.dushiquan.net/train/station/1316/",
  "https://jt.dushiquan.net/train/station/1838/",
  "https://jt.dushiquan.net/train/station/1303/",
  "https://www.shplanning.com.cn/archive/download/id/1283.html#page=3",
  "https://mjt.dushiquan.net/train/station/2656/",
  "https://tool.huiruisoft.com/train/station/53502.html",
  "https://www.gaotie.com.cn/chezhan/tianjinnan.html",
  "https://mjt.dushiquan.net/train/station/310/",
  "https://jt.dushiquan.net/train/station/1415/",
  "https://www.gaotie.com.cn/chezhan/gongzhulingnan.html",
  "https://www.gaotie.com.cn/chezhan/wafangdianxizhan.html",
  "https://jt.dushiquan.net/train/station/2691/",
  "https://tool.huiruisoft.com/train/station/26481.html",
  "https://jt.dushiquan.net/train/station/3097/",
  "https://www.jiemian.com/article/11730028.html",
  "https://mjt.dushiquan.net/train/station/503/",
  "https://jt.dushiquan.net/train/station/2456/",
  "https://mjt.dushiquan.net/train/station/2336/",
  "https://jt.dushiquan.net/train/station/585/",
  "https://tool.huiruisoft.com/train/station/22516.html",
  "https://jt.dushiquan.net/train/station/2663/",
  "https://www.laoyancheng.com/point/400.html",
  "https://www.gaotie.com.cn/chezhan/sipingdong.html",
  "https://jt.dushiquan.net/train/station/3150/",
  "https://news.iqilu.com/shandong/shandonggedi/20260519/5915326.shtml",
  "https://www.gaotie.com.cn/chezhan/chengdenanzhan.html",
  "https://train.hao86.com/%E5%AE%89%E9%A1%BA%E8%A5%BF/",
  "https://www.gaotie.com.cn/chezhan/puningzhan.html",
  "https://bkso.baidu.com/item/%E9%AB%98%E7%A2%91%E5%BA%97%E7%AB%99/6863810?fromModule=lemma_inlink",
  "https://mjt.dushiquan.net/train/station/1025/",
  "https://mjt.dushiquan.net/train/station/3495/",
  "https://bkso.baidu.com/item/%E5%B9%BF%E5%AE%81%E7%AB%99/13236014?fromModule=lemma_inlink",
  "https://jt.dushiquan.net/train/station/3186/",
  "https://www.sxdaily.com.cn/2026-05/12/content_20022681.html",
  "https://jt.dushiquan.net/train/station/959/",

  "https://gz.people.com.cn/n2/2020/1018/c194849-34356718.html",
  "https://news.sina.cn/2019-12-30/detail-iihnzhfz9169389.d.html?wm=3049_0015",
  "https://news.2500sz.com/doc/2020/05/27/588976.shtml",
  "https://bkso.baidu.com/item/%E6%98%86%E9%98%B3%E7%AB%99/66749834?fromModule=lemma_inlink",
  "https://jt.dushiquan.net/train/station/2792/",
  "https://jt.dushiquan.net/train/station/3361/",
  "https://m.thepaper.cn/newsDetail_forward_25499347",
  "https://mjt.dushiquan.net/train/station/3587/",
  "https://tool.huiruisoft.com/train/station/23475.html",
  "https://tool.huiruisoft.com/train/station/65824.html",
  "https://tool.huiruisoft.com/train/station/65830.html",
  "https://tool.huiruisoft.com/train/station/65839.html",
  "https://tool.huiruisoft.com/train/station/65842.html",
  "https://tool.huiruisoft.com/train/station/65845.html",
  "https://www.gaotie.com.cn/chezhan/changchunxi.html",
  "https://www.gaotie.com.cn/chezhan/daqingzhan.html",
  "https://www.maigoo.com/citiao/355308.html",
]);
for (const [code, name, grade, source] of referenceGrades as [string, string, number, string][]) {
  if (!/^[A-Z]{3}$/.test(code) || !name || !Number.isInteger(grade) || !railwayGradeLabels[grade] ||
      (!/^https:\/\/zh\.wikipedia\.org\/w\/index\.php\?oldid=\d+$/.test(source) && !publicGradeReferenceUrls.has(source)) || conflicts.has(identity(code, name))) continue;
  const previous = grades.get(identity(code, name));
  if (previous && (previous.grade !== grade || previous.name !== name)) {
    grades.delete(identity(code, name)); conflicts.add(identity(code, name));
  } else grades.set(identity(code, name), { name, grade, source, reference: true });
}
for (const [code, name, grade, source] of knownGrades) {
  if (typeof code === "string" && /^[A-Z]{3}$/.test(code) && typeof name === "string" && Boolean(name) && typeof source === "string" && /^https:\/\//.test(source) &&
      typeof grade === "number" && Number.isInteger(grade) && railwayGradeLabels[grade]) {
    grades.set(identity(code, name), { name, grade, source, reference: false });
  }
}

// These exact technical terminal codes represent an already existing physical station.
// Recheck the same name/position and every occurrence in the current timetable before inheriting a grade.
const verifiedAliasCache = new WeakMap<NationalTimetable, ReadonlyMap<string, NationalStation>>();
function verifiedGradeAliases(data:NationalTimetable):ReadonlyMap<string,NationalStation> {
 const cached=verifiedAliasCache.get(data);if(cached)return cached;
 const output=new Map<string,NationalStation>();
 for(const row of stationGradeAliases.aliasRows){
  const source=data.stations.filter(station=>station[0]===row.code&&station[1]===row.name),target=data.stations.filter(station=>station[0]===row.canonicalCode&&station[1]===row.canonicalName);
  if(source.length!==1||target.length!==1||row.name!==row.canonicalName||source[0][2]!==row.lon||source[0][3]!==row.lat||target[0][2]!==row.lon||target[0][3]!==row.lat)continue;
  const sourceIndex=data.stations.indexOf(source[0]),targetIndex=data.stations.indexOf(target[0]);
  const usages=data.trains.filter(trip=>trip[2].some(stop=>stop[0]===sourceIndex));
  if(!usages.length||!usages.every(([code,,stops])=>stops.at(-1)?.[0]===sourceIndex&&stops.filter(stop=>stop[0]===sourceIndex).length===1&&stops.slice(0,-1).some(stop=>stop[0]===targetIndex)&&row.trips.some(trip=>trip.code===code&&trip.stops.length===stops.length&&stops.every(([i,arrival,departure],j)=>data.stations[i]?.[0]===trip.stops[j].code&&data.stations[i]?.[1]===trip.stops[j].name&&arrival===trip.stops[j].arrival&&departure===trip.stops[j].departure))))continue;
  output.set(identity(row.code,row.name),target[0]);
 }
 verifiedAliasCache.set(data,output);return output;
}
export function railwayStationGrade(station: NationalStation, data?:NationalTimetable) {
  const [code,name,lon,lat]=station;
  const entry = grades.get(identity(code, name));
  if(entry?.name===name)return entry;
  if(!data)return undefined;
  const canonical=verifiedGradeAliases(data).get(identity(code,name));
  return canonical&&canonical[2]===lon&&canonical[3]===lat?grades.get(identity(canonical[0],canonical[1])):undefined;
}

type LocatedGradeStatus = { status: StationGradeStatus; source: string };
const statusByIdentity = new Map<string, LocatedGradeStatus>();
const statusConflicts = new Set<string>();
// Historical official 12306 passenger-halt directory plus a current same-code
// fare-mile report and actual service in the verified roster. The evidence
// concerns passenger station status only, never numeric technical grade.
const dualHaltSources = new Map(dualHaltEvidence.rows.filter(row=>/^https:\/\/www\.12306\.cn\/mormhweb\/kyyyz\/[a-z_]+\/201001\/t20100124_\d+\.html$/.test(row.officialSource)&&/^https:\/\/(?:www\.)?jprailfan\.com\//.test(row.currentCrossReference)&&row.trains.length>0).map(row=>[identity(row.code,row.name),row.officialSource]));
const exactPassengerHaltReferences = new Map<string,string>([["AHT/叆河", "https://www.jprailfan.com/tools/stat/index.php?linename=%E5%87%A4%E4%B8%8A%E7%BA%BF"], ["VGT/天桥沟", "https://www.jprailfan.com/toolst/stat/index.php?provname=%E8%BE%BD%E5%AE%81"], ["SIL/水洞", "https://news.cnjiwang.com/jwyc/202407/3864763.html"], ["GSL/果松", "https://news.cnjiwang.com/jwyc/202407/3864763.html"], ["HBL/黄柏", "https://news.cnjiwang.com/jwyc/202407/3864763.html"], ["HIM/黑井", "https://www.jprailfan.com/toolst/stat/index.php?statinfo=48083"], ["JJW/江津", "https://www.jprailfan.com/tools/stat/index.php?emphstat=%E8%B5%84%E4%B8%AD&linename=%E6%88%90%E6%B8%9D%E7%BA%BF"], ["SMM/三家寨", "https://www.jprailfan.com/toolst/stat/index.php?statinfo=50173"], ["YWX/原林", "https://jprailfan.com/tools/stat/?emphstat=%E5%93%88%E8%BE%BE&linename=%E7%89%99%E6%9E%97%E7%BA%BF"], ["WAM/威箐", "https://www.jprailfan.com/toolst/stat/index.php?statinfo=49555"], ["JPW/甲猫", "https://www.jprailfan.com/toolst/stat/index.php?provname=%E8%B4%B5%E5%B7%9E"], ["WTO/乌图美仁", "https://www.jprailfan.com/toolst/stat/index.php?statinfo=-WTO"]]);
for (const [code, name, status, source] of stationStatuses) {
  if (!/^[A-Z]{3}$/.test(code) || !name ||
      !Object.prototype.hasOwnProperty.call(stationGradeStatusLabels, status) ||
      !/^https:\/\//.test(source)) continue;
  const key = identity(code, name);
  if (statusConflicts.has(key)) continue;
  const value = status as StationGradeStatus;
  if ((value === "undetermined-reference" || value === "passenger-halt-reference") && !/^https:\/\/zh\.wikipedia\.org\/w\/index\.php\?oldid=\d+$/.test(source) && !(value === "passenger-halt-reference" && ["https://m.thepaper.cn/newsDetail_forward_32178425", "https://jl.cri.cn/2026-01-12/dcf241ac-7d88-4227-80f6-e94f302266ac.html", "https://www.thepaper.cn/newsDetail_forward_9112763", "https://www.sohu.com/a/1019215144_121123869", "https://k.sina.com.cn/article_1893892941_70e2834d020025boz.html", "https://m.thepaper.cn/newsDetail_forward_10342742"].includes(source) || value === "passenger-halt-reference" && (dualHaltSources.get(key) === source || exactPassengerHaltReferences.get(key) === source))) continue;
  const previous = statusByIdentity.get(key);
  if (previous && previous.status !== value) {
    statusByIdentity.delete(key); statusConflicts.add(key);
  } else statusByIdentity.set(key, { status: value, source });
}

export function railwayStationGradeStatus(station: NationalStation, data?:NationalTimetable) {
  if (railwayStationGrade(station,data)) return undefined;
  return statusByIdentity.get(identity(station[0], station[1]));
}

// Daily counts are scheduled train visits, not real passenger traffic and not station grades.
export function scheduledStationServiceCounts(data: NationalTimetable, date: string) {
  const counts = Array<number>(data.stations.length).fill(0);
  const today = Date.parse(date + "T00:00:00+08:00");
  const days = data.days.map(([day], index) => ({
    start: (today - Date.parse(day + "T00:00:00+08:00")) / 1000,
    flag: 1 << index,
  })).filter(({ start }) => start >= 0);
  for (const [, flags, stops] of data.trains) {
    const first = stops[0], last = stops.at(-1);
    if (!first || !last) continue;
    for (const { start, flag } of days) {
      const end = start + 86400;
      if (!(flag & flags) || first[1] >= end || last[2] < start) continue;
      const seen = new Set<number>();
      for (const [station, arrival, departure] of stops) {
        if (station < 0 || station >= counts.length || seen.has(station)) continue;
        if (arrival >= start && arrival < end || departure >= start && departure < end) {
          seen.add(station);
          counts[station]++;
        }
      }
    }
  }
  return counts;
}

export function stationDisplayModel(data: NationalTimetable, today: string) {
  const thresholds = scheduledStationServiceCounts(data, today);
  const byCode = new Map<string, NationalStation>();
  const byMode = new Map<StationDisplay, NationalStation[]>([
    ["all", data.stations], ["hidden", []], ["daily30", []], ["daily100", []], ["grade-unknown", []],
  ]);
  for (const status of Object.keys(stationGradeStatusLabels) as StationGradeStatus[]) {
    byMode.set(`grade-status-${status}`, []);
  }
  let knownGradeCount = 0, identifiedStatusCount = 0;
  data.stations.forEach((station, index) => {
    byCode.set(station[0], station);
    if (thresholds[index] >= 30) byMode.get("daily30")!.push(station);
    if (thresholds[index] >= 100) byMode.get("daily100")!.push(station);
    const record = railwayStationGrade(station,data);
    if (!record) {
      const status = railwayStationGradeStatus(station,data);
      if (status) {
        byMode.get(`grade-status-${status.status}`)!.push(station);
        identifiedStatusCount++;
      } else byMode.get("grade-unknown")!.push(station);
    } else {
      knownGradeCount++;
      const key = `grade-${record.grade}` as const;
      if (!byMode.has(key)) byMode.set(key, []);
      byMode.get(key)!.push(station);
    }
  });
  const unknownGradeCount = byMode.get("grade-unknown")!.length;
  return { byCode, byMode, unknownGradeCount, knownGradeCount, identifiedStatusCount };
}
