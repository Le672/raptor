import {readFile,writeFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";
const validCode=/^(?:[A-Z]\d{1,4}[A-Z]?|\d{4})$/;
const validTrainNo=/^[A-Z0-9]{6,24}$/i;
const bureauNames=new Set("哈尔滨 沈阳 北京 太原 呼和浩特 郑州 武汉 西安 济南 上海 南昌 广州 南宁 成都 昆明 兰州 乌鲁木齐 青藏".split(" ").map(n=>n+"局"));
const independentNames=new Set(["广州地铁","港铁","金温铁道","桃威铁路"]);
const permittedName=name=>bureauNames.has(name)||independentNames.has(name);
const endpoint="https://kyfw.12306.cn/wxxcx/wechat/bigScreen/queryTrainBureau";
function rosterIdentities(timetable){
  if(timetable?.schema!==1 || !Array.isArray(timetable.trains)||timetable.trains.length>25000)throw new Error("Invalid nationwide timetable");
  const dates=(timetable.days??[]).slice(0,7).map((row,index)=>({date:row?.[0],bit:1<<index}))
    .filter(({date})=>typeof date==="string" && /^\d{4}-\d{2}-\d{2}$/.test(date));
  const identities=new Map(), codes=new Map(), byCodeDate=new Map();
  let invalidRows=0,duplicateRows=0;
  for(const row of timetable.trains){
    if(!Array.isArray(row)||!validCode.test(row[0]||"")||!validTrainNo.test(row[4]||"")||!Number.isInteger(row[1])||row[1]<=0){invalidRows++;continue;}
    const [code,mask,,,id]=row,key=`${code}/${id}`;
    if(identities.has(key))duplicateRows++;
    const item=identities.get(key)??{code,id,dates:new Set()};
    identities.set(key,item);
    if(!codes.has(code))codes.set(code,new Set());codes.get(code).add(id);
    for(const {date,bit} of dates){
      if(!(mask&bit))continue;
      item.dates.add(date);
      const k=`${code}/${date}`;
      if(!byCodeDate.has(k))byCodeDate.set(k,new Set());byCodeDate.get(k).add(id);
    }
  }
  const eligible=new Map();
  for(const [key,item] of identities){
    const unique=[...item.dates].filter(date=>byCodeDate.get(`${item.code}/${date}`).size===1).sort();
    if(dates.length?unique.length:codes.get(item.code).size===1)eligible.set(key,{...item,dates:unique});
  }
  return {eligible,coverage:{validIdentities:identities.size,eligible:eligible.size,excludedAmbiguous:identities.size-eligible.size,invalidRows,duplicateRows}};
}
export function candidates(timetable){return [...rosterIdentities(timetable).eligible.values()].map(({code,id})=>[code,id]);}
export function rosterCoverage(timetable){return rosterIdentities(timetable).coverage;}
export function dutyName(payload){
  if(payload?.status!==0||payload.httpCode!==200||payload.content?.status!==0)return null;
  return normalizeBureau(payload.content?.data?.bureauName);
}
export function datedBureauName(payload){
  return payload?.status===true ? normalizeBureau(payload.data?.bureau_code_name) : null;
}
function normalizeBureau(input){
  if(typeof input!=="string"||input.length>50)return null;
  let name=input.trim().replace(/^中国铁路/,"").replace(/集团(?:有限)?公司$/,"").replace(/铁路局$/,"局");
  if(["广州地铁","广州地铁集团","广东城际","广东城际运营公司","广东城际铁路运营公司","广东城际铁路运营有限公司"].includes(name))return "广州地铁";
  if(["港铁","港铁公司","港鐵","香港铁路","香港铁路有限公司","香港鐵路有限公司","MTR"].includes(name))return "港铁";
  if(["金温铁道","浙江金温铁道开发有限公司"].includes(name))return "金温铁道";
  if(["桃威铁路","威海桃威铁路有限公司"].includes(name))return "桃威铁路";
  if(["广铁集团","广铁","广州铁路"].includes(name))name="广州局";
  if(["青藏","青藏铁路","青藏集团","青藏公司"].includes(name))name="青藏局";
  return bureauNames.has(name) ? name : bureauNames.has(name+"局") ? name+"局" : null;
}
export function rosterQueryDates(timetable,today){
  const result=new Map();
  for(const [key,{dates}] of rosterIdentities(timetable).eligible){
    const date=dates.filter(day=>day<=today).at(-1)??dates[0];
    if(date)result.set(key,date);
  }
  return result;
}
// Offline-only import of individually captured public 12306 responses. Each
// code/date must correspond to one exact train identity in the dated roster.
// Existing references keep their original timestamp and are never called fresh.
export function mergeRecordedBureaus(timetable,previous,evidence,{now=Date.now()}={}){
  const {eligible,coverage}=rosterIdentities(timetable);
  const valid=new Map(),conflicts=new Set(),maxAge=21*86400000;
  const previousRows=[...(Array.isArray(previous?.rows)?previous.rows:[]),...(Array.isArray(previous?.archivedRows)?previous.archivedRows:[])];
  const priorDated=Array.isArray(previous?.datedRows)?previous.datedRows:[];
  const priorLegacy=Array.isArray(previous?.legacyAuditRows)?previous.legacyAuditRows:[];
  const legacyAudit=new Map();
  for(const row of [...priorLegacy,...previousRows]) if(Array.isArray(row)&&row.length===4) legacyAudit.set(JSON.stringify(row),row);
  const dated=new Map(),dateConflicts=new Set(Array.isArray(previous?.datedConflicts)?previous.datedConflicts:[]),conflictingRows=new Map((Array.isArray(previous?.conflictingDatedRows)?previous.conflictingDatedRows:[]).map(row=>[JSON.stringify(row),row]));
  const priorConflictCount=dateConflicts.size;
  function retainDated(row) {
    const meta=row?.[4];
    if(!Array.isArray(row)||!validCode.test(row[0]||"")||!validTrainNo.test(row[1]||"")||!permittedName(row[2])||
       !Number.isSafeInteger(row[3])||row[3]>now||now-row[3]>maxAge||meta?.source!=="12306"||meta.endpoint!==endpoint||
       typeof meta.queryDate!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(meta.queryDate)||normalizeBureau(meta.rawBureau)!==row[2])return false;
    const key=`${meta.queryDate}/${row[0]}/${row[1]}`,saved=dated.get(key);
    if(dateConflicts.has(key)){conflictingRows.set(JSON.stringify(row),row);return false;}
    if(saved&&saved[2]!==row[2]){dated.delete(key);dateConflicts.add(key);conflictingRows.set(JSON.stringify(saved),saved);conflictingRows.set(JSON.stringify(row),row);return false;}
    if(saved&&saved[3]>=row[3])return false;
    dated.set(key,row);return true;
  }
  for(const row of [...previousRows,...priorDated])retainDated(row);
  for(const row of previousRows){
    if(!Array.isArray(row)||!validCode.test(row[0]||"")||!validTrainNo.test(row[1]||"")||!permittedName(row[2])||!Number.isSafeInteger(row[3])||row[3]>now||now-row[3]>maxAge)continue;
    const key=`${row[0]}/${row[1]}`,saved=valid.get(key);
    if(conflicts.has(key))continue;
    if(saved&&saved[3]===row[3]&&saved[2]!==row[2]){valid.delete(key);conflicts.add(key);continue;}
    if(!saved||saved[3]<row[3])valid.set(key,row);
  }
  const checked=new Set();let rejectedEvidence=0;
  for(const proof of Array.isArray(evidence)?evidence:[]){
    const key=`${proof?.code}/${proof?.trainNo}`,item=eligible.get(key);
    const name=datedBureauName(proof?.response);
    if(!item||!item.dates.includes(proof.queryDate)||proof.endpoint!==endpoint||!Number.isSafeInteger(proof.checkedAt)||proof.checkedAt>now||now-proof.checkedAt>maxAge||!name){rejectedEvidence++;continue;}
    const rawBureau=proof.response.data.bureau_code_name,code=proof.response.data.bureau_code;
    const row=[item.code,item.id,name,proof.checkedAt,{queryDate:proof.queryDate,rawBureau,bureauCode:typeof code==="string"&&/^[A-Z0-9]{1,8}$/i.test(code)?code:null,source:"12306",endpoint}];
    if(!retainDated(row))continue;
    const saved=valid.get(key);
    if(!saved||saved[3]<row[3]||saved.length===4)valid.set(key,row);
    checked.add(key);
  }
  const compare=(a,b)=>a[0].localeCompare(b[0])||a[1].localeCompare(b[1]);
  const rows=[...valid].filter(([key])=>eligible.has(key)).map(([,row])=>row).sort(compare);
  // The archive retains unexpired exact observations for off-roster trains but
  // never counts them as coverage of this roster. Reappearing trains can reuse
  // their original evidence, without changing the observation time.
  const archivedRows=[...valid].filter(([key])=>!eligible.has(key)).map(([,row])=>row).sort(compare);
  const datedRows=[...dated.values()].sort((a,b)=>compare(a,b)||a[4].queryDate.localeCompare(b[4].queryDate));
  const datedByDay={}, confirmedIdentities=new Set();
  for(const row of datedRows){
    const key=`${row[0]}/${row[1]}`,date=row[4].queryDate;
    if(!eligible.get(key)?.dates.includes(date))continue;
    datedByDay[date]=(datedByDay[date]??0)+1;
    confirmedIdentities.add(key);
  }
  return {schema:1,provenanceSchema:2,generatedAt:checked.size||dateConflicts.size>priorConflictCount?now:previous?.generatedAt??now,eligible:eligible.size,attempted:checked.size,updated:checked.size,retained:rows.length-checked.size,unknown:eligible.size-confirmedIdentities.size,legacyUnknown:eligible.size-rows.length,verifiedDatedIdentities:confirmedIdentities.size,unknownDatedIdentities:eligible.size-confirmedIdentities.size,datedByDay,rejectedEvidence,coverage,stopped:"offline-evidence-only",rows,archivedRows,datedRows,datedConflicts:[...dateConflicts],conflictingDatedRows:[...conflictingRows.values()],legacyAuditRows:[...legacyAudit.values()]};
}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export async function collect(roster,previous,{lookup,pause=sleep,now=Date.now,budget=16500000,gap=1300,missingOnly=false}){
  const started=now(), maxAge=21*86400000;
  const previousRows=Array.isArray(previous?.rows)?previous.rows:[];
  const valid=new Map(previousRows.filter(row=>Array.isArray(row)&&validCode.test(row[0])&&validTrainNo.test(row[1])&&permittedName(row[2])&&Number.isSafeInteger(row[3])&&row[3]<=started&&started-row[3]<=maxAge).map(row=>[`${row[0]}/${row[1]}`,row]));
  const ordered=roster.map(([code,id])=>({code,id,key:`${code}/${id}`})).sort((a,b)=>(valid.get(a.key)?.[3]??0)-(valid.get(b.key)?.[3]??0));
  const result=new Map(ordered.filter(x=>valid.has(x.key)).map(x=>[x.key,valid.get(x.key)]));
  let attempted=0,updated=0,failures=0,stopped=null;
  for(const item of ordered){
    // Historical observations do not establish a current service date; never skip solely because legacy exists.
    if(now()-started>=budget){stopped="time-budget";break;}
    if(attempted)await pause(gap);
    if(now()-started>=budget){stopped="time-budget";break;}
    attempted++;
    try{
      const status=await lookup(item.code,item.id);
      if(status.stop){stopped=status.stop;break;}
      if(status.failed)throw new Error("upstream unavailable");
      failures=0;
      if(status.name){result.set(item.key,[item.code,item.id,status.name,now()]);updated++;}
    }catch{
      if(++failures>=3){stopped="upstream-unavailable";break;}
    }
  }
  return {schema:1,generatedAt:now(),eligible:roster.length,attempted,updated,stopped,rows:[...result.values()].sort((a,b)=>a[0].localeCompare(b[0]))};
}
// Automated scraping is not an approved 12306 interface. The executable
// collector only validates previously captured official evidence. A future
// operator-approved data source must be integrated separately and explicitly.
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [mode,input,prior,output,evidencePath]=process.argv.slice(2);
  if(mode!=="--offline"||!input||!prior||!output||!evidencePath)throw new Error("Use --offline <schedule> <previous> <output> <recorded-evidence>; network collection is disabled.");
  const timetable=JSON.parse(await readFile(input,"utf8"));
  if(candidates(timetable).length<4000)throw new Error("Roster incomplete; keep the last snapshot");
  const previous=await readFile(prior,"utf8").then(JSON.parse).catch(error=>{if(error.code==="ENOENT")return null;throw error;});
  const evidence=JSON.parse(await readFile(evidencePath,"utf8"));
  if(!Array.isArray(evidence))throw new Error("Invalid recorded evidence list");
  const batch=mergeRecordedBureaus(timetable,previous,evidence);
  console.log(JSON.stringify({...batch,rows:batch.rows.length,archivedRows:batch.archivedRows.length,datedRows:batch.datedRows.length,datedConflicts:batch.datedConflicts.length,conflictingDatedRows:batch.conflictingDatedRows.length,legacyAuditRows:batch.legacyAuditRows.length}));
  const migrated=previous?.provenanceSchema!==2;
  if(!batch.updated&&!migrated&&(previous?.datedConflicts?.length??0)===batch.datedConflicts.length)console.log("No new validated evidence. The published data will not be overwritten or given a new timestamp.");
  else await writeFile(output,JSON.stringify(batch));
}
