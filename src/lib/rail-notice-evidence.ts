import type { NationalTimetable, NationalTrain } from "./rail-national";
import { isJourneyDate } from "./train-position";
import type { TrainJourney } from "./train-position";
type NoticeIdentity = {
  date:string; code:string; trainNo:string; fromCode:string; from:string; toCode:string; to:string;
  departure:string; arrival:string; arrivalDay:number;
};
type NoticeSource={url:string;published:string;publisher:string};
type NoticeProof={source:number;range:string;noticeDeparture:string|null;noticeArrival:string|null;noticeOvernight:boolean|null};
type NoticeRow=NoticeIdentity & {notOfficialDuty:true;proofs:NoticeProof[]};
type ResolvedNotice={source:NoticeSource;range:string;noticeDeparture:string|null;noticeArrival:string|null;noticeOvernight:boolean|null};
type NoticeIndex={sources:(NoticeSource|null)[];rows:Map<string,NoticeRow>};
const codePattern=/^(?:[A-Z]\d{1,4}[A-Z]?|\d{4})$/;
const telecode=/^[A-Z]{3}$/;
const trainNoPattern=/^[A-Za-z0-9]{6,32}$/;
const hhmm=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const normalize=(name:string)=>name.normalize("NFKC").replace(/\s+/g,"");
// The current national feed retains an anomalous exact 徐州东 code. Permit it only with its exact name; do not equate it with any other code.
const validStationCode=(code:string,name:string)=>telecode.test(code)||(code==="UUH/"&&normalize(name)==="徐州东");
const key=(identity:Pick<NoticeIdentity,"date"|"code"|"trainNo">)=>[identity.date,identity.code,identity.trainNo].join("/");
function sourceOf(value:unknown):NoticeSource|null{
  if(!value||typeof value!=="object")return null;
  const v=value as Partial<NoticeSource>;
  if(typeof v.url!=="string"||v.url.length>250||typeof v.published!=="string"||!isJourneyDate(v.published)||typeof v.publisher!=="string"||!/^中国铁路[\u4e00-\u9fff]{2,12}集团有限公司$/.test(v.publisher))return null;
  try{
    const url=new URL(v.url);
    if(url.protocol!=="https:"||!["www.12306.cn","kyfw.12306.cn","hzfw.12306.cn","mobile.12306.cn","dynamic.12306.cn"].includes(url.hostname)||url.username||url.password||url.port||url.search||url.hash)return null;
    if(!new RegExp("^/mormhweb/zxdt_news/"+v.published.replace(/-/g,"").slice(0,6)+"/t"+v.published.replace(/-/g,"")+"_\\d+\\.html$").test(url.pathname))return null;
    return {url:url.toString(),published:v.published,publisher:v.publisher};
  }catch{return null;}
}
function validIdentity(v:Partial<NoticeIdentity>):v is NoticeIdentity{
 return typeof v.date==="string"&&isJourneyDate(v.date)&&typeof v.code==="string"&&codePattern.test(v.code)&&typeof v.trainNo==="string"&&trainNoPattern.test(v.trainNo)&&typeof v.fromCode==="string"&&typeof v.toCode==="string"&&typeof v.from==="string"&&v.from.length>0&&v.from.length<=50&&typeof v.to==="string"&&v.to.length>0&&v.to.length<=50&&validStationCode(v.fromCode,v.from)&&validStationCode(v.toCode,v.to)&&typeof v.departure==="string"&&hhmm.test(v.departure)&&typeof v.arrival==="string"&&hhmm.test(v.arrival)&&Number.isInteger(v.arrivalDay)&&v.arrivalDay!>=0&&v.arrivalDay!<=7;
}
function sameIdentity(a:NoticeIdentity,b:NoticeIdentity){
 return key(a)===key(b)&&a.fromCode===b.fromCode&&a.toCode===b.toCode&&normalize(a.from)===normalize(b.from)&&normalize(a.to)===normalize(b.to)&&a.departure===b.departure&&a.arrival===b.arrival&&a.arrivalDay===b.arrivalDay;
}
/** A separate publication reference, never inserted into the dated-duty or operator index. */
export function buildNoticeIndex(raw:unknown):NoticeIndex{
 const index:NoticeIndex={sources:[],rows:new Map()};
 if(!raw||typeof raw!=="object")return index;
 const data=raw as {schema?:unknown;kind?:unknown;notOfficialDuty?:unknown;sources?:unknown;rows?:unknown};
 if(data.schema!==1||data.kind!=="additional-service-announcement"||data.notOfficialDuty!==true||!Array.isArray(data.sources)||data.sources.length>10000||!Array.isArray(data.rows)||data.rows.length>50000)return index;
 index.sources=data.sources.map(sourceOf);
 const conflict=new Set<string>();
 for(const rawRow of data.rows){
  if(!rawRow||typeof rawRow!=="object")continue;
  const row=rawRow as NoticeRow;
  if(row.notOfficialDuty!==true||!validIdentity(row)||!Array.isArray(row.proofs)||row.proofs.length>20)continue;
  const ID=key(row),previous=index.rows.get(ID);
  if(conflict.has(ID))continue;
  if(previous&&!sameIdentity(previous,row)){index.rows.delete(ID);conflict.add(ID);continue;}
  const proofs=row.proofs.filter(p=>p&&Number.isSafeInteger(p.source)&&p.source>=0&&p.source<index.sources.length&&index.sources[p.source]&&index.sources[p.source]!.published<=row.date&&typeof p.range==="string"&&p.range.length>0&&p.range.length<=100&&((p.noticeDeparture===null&&p.noticeArrival===null&&p.noticeOvernight===null)||(p.noticeDeparture===row.departure&&p.noticeArrival===row.arrival&&p.noticeOvernight===Boolean(row.arrivalDay))));
  if(proofs.length)index.rows.set(ID,{...row,proofs:[...(previous?.proofs??[]),...proofs]});
 }
 return index;
}
function clock(seconds:number):string{return String(Math.floor(seconds/3600)%24).padStart(2,"0")+":"+String(Math.floor(seconds/60)%60).padStart(2,"0");}
export function noticeIdentityForNational(data:NationalTimetable,train:NationalTrain):NoticeIdentity|null{
 if(!train.trainNo)return null;
 const di=data.days.findIndex(day=>day[0]===train.date);
 if(di<0||data.days.filter(day=>day[0]===train.date).length!==1)return null;
 const trips=data.trains.filter(t=>t[0]===train.code&&t[4]===train.trainNo&&Boolean(t[1]&(1<<di)));
 if(trips.length!==1)return null;
 const first=trips[0][2][0],last=trips[0][2].at(-1);
 if(!first||!last)return null;
 const from=data.stations[first[0]],to=data.stations[last[0]];
 if(!from||!to||normalize(from[1])!==normalize(train.from)||normalize(to[1])!==normalize(train.to))return null;
 const identity={date:train.date,code:train.code,trainNo:train.trainNo,fromCode:from[0],from:from[1],toCode:to[0],to:to[1],departure:clock(first[2]),arrival:clock(last[1]),arrivalDay:Math.floor(last[1]/86400)};
 return validIdentity(identity)?identity:null;
}
export function noticeIdentityForJourney(journey:TrainJourney):NoticeIdentity|null{
 if(!journey.trainNo||journey.stops.length<2||!isJourneyDate(journey.date))return null;
 const start=Date.parse(journey.date+"T00:00:00+08:00"),from=journey.stops[0],to=journey.stops.at(-1)!;
 const departure=(from.departureAt-start)/1000,arrival=(to.arrivalAt-start)/1000;
 if(!Number.isFinite(departure)||!Number.isFinite(arrival)||departure<0||arrival<departure)return null;
 const row={date:journey.date,code:journey.train,trainNo:journey.trainNo,fromCode:from.telecode,from:from.station,toCode:to.telecode,to:to.station,departure:clock(departure),arrival:clock(arrival),arrivalDay:Math.floor(arrival/86400)};
 return validIdentity(row)?row:null;
}
export function findRailNotices(index:NoticeIndex,identity:NoticeIdentity|null):ResolvedNotice[]{
 if(!identity||!validIdentity(identity))return [];
 const row=index.rows.get(key(identity));if(!row||!sameIdentity(row,identity))return [];
 const seen=new Set<string>();return row.proofs.flatMap(p=>{const source=index.sources[p.source];if(!source||seen.has(source.url))return [];seen.add(source.url);return [{source,range:p.range,noticeDeparture:p.noticeDeparture,noticeArrival:p.noticeArrival,noticeOvernight:p.noticeOvernight}];});
}
let indexPromise:Promise<NoticeIndex>|null=null;
export async function loadRailNotices(identity:NoticeIdentity|null):Promise<ResolvedNotice[]>{
 if(!identity)return [];
 if(!indexPromise)indexPromise=import("../data/rail-notice-evidence.json").then(({default:value})=>buildNoticeIndex(value)).catch(()=>{indexPromise=null;return {sources:[],rows:new Map()};});
 return findRailNotices(await indexPromise,identity);
}
export type {NoticeIdentity,ResolvedNotice};
