import {readFile,writeFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";
const validCode=/^(?:[A-Z]\d{1,4}[A-Z]?|\d{4})$/;
const validTrainNo=/^[A-Z0-9]{6,24}$/i;
const bureauNames=new Set("哈尔滨 沈阳 北京 太原 呼和浩特 郑州 武汉 西安 济南 上海 南昌 广州 南宁 成都 昆明 兰州 乌鲁木齐 青藏".split(" ").map(n=>n+"局"));
const endpoint="https://kyfw.12306.cn/wxxcx/wechat/bigScreen/queryTrainBureau";
export function candidates(timetable){
  if(timetable?.schema!==1 || !Array.isArray(timetable.trains)||timetable.trains.length>25000)throw new Error("Invalid nationwide timetable");
  const map=new Map(),conflicts=new Set();
  for(const row of timetable.trains){
    if(!Array.isArray(row)||!validCode.test(row[0]||"")||!validTrainNo.test(row[4]||"")||!row[1])continue;
    if(map.has(row[0])&&map.get(row[0])!==row[4])conflicts.add(row[0]);
    else if(!map.has(row[0]))map.set(row[0],row[4]);
  }
  return [...map].filter(([code])=>!conflicts.has(code));
}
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
  if(["广铁集团","广铁","广州铁路"].includes(name))name="广州局";
  if(["青藏","青藏铁路","青藏集团"].includes(name))name="青藏局";
  return bureauNames.has(name) ? name : bureauNames.has(name+"局") ? name+"局" : null;
}
export function rosterQueryDates(timetable, today) {
  const dates=(timetable.days??[]).slice(0,7).map((row,index)=>({date:row?.[0],bit:1<<index}))
    .filter(({date})=>typeof date==="string" && /^\d{4}-\d{2}-\d{2}$/.test(date));
  const result=new Map();
  for(const [code,mask,,,id] of timetable.trains){
    if(!Number.isInteger(mask))continue;
    const running=dates.filter(({bit})=>mask&bit).map(({date})=>date).sort();
    const key=`${code}/${id}`;
    const date=running.filter(day=>day<=today).at(-1)??running[0];
    if(!date)continue;
    const saved=result.get(key);
    if(!saved || (date<=today && (saved>today || date>saved)) || (date>today && saved>today && date<saved))result.set(key,date);
  }
  return result;
}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export async function collect(roster,previous,{lookup,pause=sleep,now=Date.now,budget=16500000,gap=1300,missingOnly=false}){
  const started=now(), maxAge=21*86400000;
  const previousRows=Array.isArray(previous?.rows)?previous.rows:[];
  const valid=new Map(previousRows.filter(row=>Array.isArray(row)&&validCode.test(row[0])&&validTrainNo.test(row[1])&&bureauNames.has(row[2])&&Number.isSafeInteger(row[3])&&row[3]<=started&&started-row[3]<=maxAge).map(row=>[`${row[0]}/${row[1]}`,row]));
  const ordered=roster.map(([code,id])=>({code,id,key:`${code}/${id}`})).sort((a,b)=>(valid.get(a.key)?.[3]??0)-(valid.get(b.key)?.[3]??0));
  const result=new Map(ordered.filter(x=>valid.has(x.key)).map(x=>[x.key,valid.get(x.key)]));
  let attempted=0,updated=0,failures=0,stopped=null;
  for(const item of ordered){
    if(missingOnly&&valid.has(item.key))continue;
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
async function lookup(code,date){
  if(!date)return {name:null};
  const url=new URL(endpoint);
  url.search=new URLSearchParams({queryDate:date.replaceAll("-",""),trainCode:code}).toString();
  const res=await fetch(url,{method:"GET",headers:{Accept:"application/json"},redirect:"manual",signal:AbortSignal.timeout(9000)});
  if([401,403,423,429].includes(res.status)||res.headers.has("Retry-After"))return {stop:"upstream-refused-or-throttled"};
  if(res.status>=300&&res.status<400)return {stop:"upstream-redirect"};
  if(!res.ok||!res.headers.get("content-type")?.includes("json"))return {failed:true};
  return {name:datedBureauName(await res.json())};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [input,prior,output]=process.argv.slice(2);
  const timetable=JSON.parse(await readFile(input,"utf8"));
  const roster=candidates(timetable);
  const today=new Date(Date.now()+8*3600_000).toISOString().slice(0,10);
  const dates=rosterQueryDates(timetable,today);
  if(roster.length<4000)throw new Error("Roster incomplete; keep the last snapshot");
  const previous=await readFile(prior,"utf8").then(JSON.parse).catch(error=>{if(error.code==="ENOENT")return null;throw error;});
  const batch=await collect(roster,previous,{lookup:(code,id)=>lookup(code,dates.get(`${code}/${id}`)),missingOnly:process.env.RAIL_BUREAU_MISSING_ONLY==="1"});
  console.log(JSON.stringify({...batch,rows:batch.rows.length}));
  if(!batch.updated||!batch.rows.length){
    console.log("No validated update. The published data will not be overwritten.");
  }else{
    await writeFile(output,JSON.stringify(batch));
  }
}
