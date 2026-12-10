import { memo, useEffect, useRef, useState } from 'react';
import { browserTargets, hourOf, HOUR, latencyBand, regionalSample, runBrowserChecks, type RegionalHistory, type TimelineSample } from '@/lib/status-timeline';
const CACHE='yukino-status:local-timeline-v1';
type Bucket=Record<string,TimelineSample>;
type LocalHistory=Record<string,Bucket>;
export type LegacyHour={hour:number;states:Record<string,string>}|null;
const sourceLabels=['新加坡','加拿大','本机'];
const legend=[['fast','＜1000 ms'],['fair','1000–1999 ms'],['slow','2000–3999 ms'],['very-slow','≥4000 ms'],['error','故障'],['unknown','未确认'],['missing','无记录'],['no-latency','旧记录无延迟']] as const;
function prune(records:LocalHistory,now=Date.now()) {
  const last=hourOf(now);
  return Object.fromEntries(Object.entries(records).filter(([k])=>Number(k)>=last-71*HOUR&&Number(k)<=last));
}
export function useLocalStatus(){
  const [points,setPoints]=useState<LocalHistory>(()=>{try{return prune(JSON.parse(localStorage.getItem(CACHE)||'{}'));}catch{return {};}});
  const [progress,setProgress]=useState<{done:number;total:number;running:boolean}>({done:0,total:0,running:false});
  const controller=useRef<AbortController|null>(null);
  const pendingPoints=useRef<LocalHistory>(points);
  useEffect(()=>()=>controller.current?.abort(),[]);
  async function measure(urls:readonly string[]){
    if(controller.current) return;
    const targets=browserTargets(urls);
    if(!targets.length) return;
    const job=new AbortController();controller.current=job;
    let done=0;setProgress({done,total:targets.length,running:true});
    try{
      await runBrowserChecks(targets,(url,sample)=>{
        const hour=String(hourOf(Date.now()));
        const latest=prune(pendingPoints.current);
        latest[hour]={...latest[hour],[url]:sample};
        pendingPoints.current=latest;
        setProgress({done:++done,total:targets.length,running:true});
      },job.signal);
      if(!job.signal.aborted)setPoints(pendingPoints.current);
      try{localStorage.setItem(CACHE,JSON.stringify(pendingPoints.current));}catch{/* Private or full local storage. */}
    }finally{controller.current=null;if(!job.signal.aborted)setProgress({done,total:targets.length,running:false});}
  }
  return {points,progress,measure};
}
export function useRegionalHistory() {
  const [history,set]=useState<RegionalHistory|null>(null);
  useEffect(()=>{
    const scope=new AbortController();
    const read=async()=>{
      try{
        const r=await fetch('https://status.yukino.bond/api/region-history',{credentials:'omit',signal:scope.signal});
        if(!r.ok) return;
        const x=await r.json();
        if(!scope.signal.aborted&&Number.isFinite(x.end)&&Array.isArray(x.singapore)&&x.singapore.length===72&&Array.isArray(x.canada)&&x.canada.length===72) set(x);
      }catch{/* Preserve the last verified regional history. */}
    };
    void read();
    const timer=setInterval(read,180000);
    return ()=>{scope.abort();clearInterval(timer);};
  },[]);
  return history;
}
export function StatusTimelineLegend(){
  return <div className="status-latency-legend" aria-label="延迟图例"><span>每格从上到下：新加坡 / 加拿大 / 本机</span>{legend.map(([id,label])=><span key={id}><i aria-hidden="true" className={'status-latency-'+id}/>{label}</span>)}</div>;
}
function explain(probe:TimelineSample|null){
  if(!probe) return '无记录';
  const ms=probe.latency===null?'':` · ${probe.latency} ms`;
  if(probe.state==='opaque') return '已收到响应（HTTP 状态不可读）'+ms;
  if(probe.state==='error') return '确认故障'+ms;
  if(probe.state==='unknown') return '未确认'+ms;
  return probe.latency===null?'可访问（旧记录无延迟）':'可访问'+ms;
}
export const StatusThreeLane=memo(function StatusThreeLane({url,name,now,history,legacy,local,onSelect}:{url:string;name:string;now:number;history:RegionalHistory|null;legacy:{end:number;hours:LegacyHour[]}|null;local:LocalHistory;onSelect:(value:string)=>void}){
  const end=Math.max(history?.end??0,legacy?.end??0,hourOf(now));
  return <div className="status-hours status-hours-three" aria-label={name+' 最近72小时三路检测'}>{Array.from({length:72},(_,i)=>{
    const ts=end-(71-i)*HOUR;
    const j=history?71-(history.end-ts)/HOUR:-1, k=legacy?71-(legacy.end-ts)/HOUR:-1;
    const old=legacy?.hours[k]?.states?.[url];
    const historicalCanada=['reachable','unknown','error'].includes(old||'')?{state:old as TimelineSample['state'],latency:null}:null;
    const samples=[regionalSample(history?.singapore[j],url),regionalSample(history?.canada[j],url)||historicalCanada,local[String(ts)]?.[url]??null];
    const time=new Date(ts).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
    const detail=`${name} · ${time}–下一小时：`+samples.map((s,p)=>sourceLabels[p]+' '+explain(s)).join('；');
    return <button type="button" key={ts} className="status-hour status-hour-three" title={detail} aria-label={detail} onClick={()=>onSelect(detail)}>{samples.map((s,p)=><span key={p} aria-hidden="true" className={'status-latency-'+latencyBand(s)}/>)}</button>;
  })}</div>;
} );
