import { createPortal } from 'react-dom';
import { Bell, X } from 'lucide-react';
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { browserTargets, hourOf, HOUR, latencyBand, regionalSample, runBrowserChecks, type RegionalHistory, type TimelineSample } from '@/lib/status-timeline';
const CACHE='yukino-status:local-latest-v2';
const LEGACY_CACHE='yukino-status:local-timeline-v1';
type LocalCheck={checkedAt:number;sample:TimelineSample};
type LocalResults=Record<string,LocalCheck>;
export type LegacyHour={hour:number;states:Record<string,string>}|null;
export type StatusHourDetail={name:string;time:string;rows:{label:string;text:string;band:ReturnType<typeof latencyBand>}[]};
const sourceLabels=['新加坡','加拿大'];
const legend=[['fast','＜1000 ms'],['fair','1000–1999 ms'],['slow','2000–3999 ms'],['very-slow','≥4000 ms'],['error','故障'],['unknown','未确认'],['missing','无记录'],['no-latency','旧记录无延迟']] as const;
function readLocalResults():LocalResults {
  try {
    const cached=localStorage.getItem(CACHE);
    if(cached) return JSON.parse(cached) || {};
    const old=JSON.parse(localStorage.getItem(LEGACY_CACHE)||'{}') as Record<string,Record<string,TimelineSample>>;
    const latest:LocalResults=Object.create(null);
    for(const [hour,records] of Object.entries(old)){
      const checkedAt=Number(hour);
      if(!Number.isFinite(checkedAt)||!records) continue;
      for(const [url,sample] of Object.entries(records)) {
        if(sample&&(!latest[url]||latest[url].checkedAt<checkedAt)) latest[url]={sample,checkedAt};
      }
    }
    return latest;
  }catch{return {};}
}

export function useLocalStatus(){
  const [points,setPoints]=useState<LocalResults>(readLocalResults);
  const [progress,setProgress]=useState<{done:number;total:number;running:boolean}>({done:0,total:0,running:false});
  const controller=useRef<AbortController|null>(null);
  const pendingPoints=useRef<LocalResults>(points);
  useEffect(()=>()=>controller.current?.abort(),[]);
  async function measure(urls:readonly string[]){
    if(controller.current) return;
    const targets=browserTargets(urls);
    if(!targets.length) return;
    const job=new AbortController();controller.current=job;
    let done=0;setProgress({done,total:targets.length,running:true});
    try{
      await runBrowserChecks(targets,(url,sample)=>{
        pendingPoints.current={...pendingPoints.current,[url]:{checkedAt:Date.now(),sample}};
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
  return <div className="status-latency-legend" aria-label="延迟图例"><span>历史格：上方新加坡，下方加拿大；右侧是本机最近一次</span>{legend.map(([id,label])=><span key={id}><i aria-hidden="true" className={'status-latency-'+id}/>{label}</span>)}</div>;
}
function explain(probe:TimelineSample|null){
  if(!probe) return '无记录';
  const ms=probe.latency===null?'':` · ${probe.latency} ms`;
  if(probe.state==='opaque') return '已收到响应（HTTP 状态不可读）'+ms;
  if(probe.state==='error') return '确认故障'+ms;
  if(probe.state==='unknown') return '未确认'+ms;
  return probe.latency===null?'可访问（旧记录无延迟）':'可访问'+ms;
}
export const StatusTimeline=memo(function StatusTimeline({url,name,now,history,legacy,local,onSelect}:{url:string;name:string;now:number;history:RegionalHistory|null;legacy:{end:number;hours:LegacyHour[]}|null;local:LocalCheck|undefined;onSelect:(value:StatusHourDetail, trigger:HTMLButtonElement)=>void}){
  const end=Math.max(history?.end??0,legacy?.end??0,hourOf(now));
  const localText=local?explain(local.sample):'尚未测速，可点击「重新检测」';
  return <div className="status-timeline-strip">
    <div className="status-hours-scroll">
      <div role="group" className="status-hours status-hours-dual" aria-label={name+' 最近72小时双节点检测'}>{Array.from({length:72},(_,i)=>{
    const ts=end-(71-i)*HOUR;
    const j=history?71-(history.end-ts)/HOUR:-1, k=legacy?71-(legacy.end-ts)/HOUR:-1;
    const old=legacy?.hours[k]?.states?.[url];
    const historicalCanada=['reachable','unknown','error'].includes(old||'')?{state:old as TimelineSample['state'],latency:null}:null;
    const samples=[regionalSample(history?.singapore[j],url),regionalSample(history?.canada[j],url)||historicalCanada];
    const time=new Date(ts).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
    const rows:StatusHourDetail["rows"]=samples.map((s,p)=>({label:sourceLabels[p],text:explain(s),band:latencyBand(s)}));
    const detail=name+' · '+time+'–下一小时：'+rows.map(row=>row.label+' '+row.text).join('；');
    return <button type="button" key={ts} className="status-hour status-hour-dual" title={detail} aria-label={detail} onClick={event=>onSelect({name,time:time+' 起 · 1 小时',rows},event.currentTarget)}>{rows.map(row=><span key={row.label} aria-hidden="true" className={'status-latency-'+row.band}/>)}</button>;
      })}</div>
      <div className="status-timeline-axis"><span>71 小时前</span><span>每格 1 小时</span><span>当前小时</span></div>
    </div>
    <div className="status-local-column">
      <button type="button" className="status-local-cell" aria-label={name+' · 本机测速：'+localText}
        onClick={event=>onSelect({name,time:local?'本机最近一次 · '+new Date(local.checkedAt).toLocaleString('zh-CN'):'本机最近一次',rows:[{label:'本机',text:localText,band:latencyBand(local?.sample)}]},event.currentTarget)}>
        <i aria-hidden="true" className={'status-latency-'+latencyBand(local?.sample)} />
        <span>{local ? local.sample.latency===null ? '未确认' : local.sample.latency+' ms' : '未测'}</span>
      </button>
      <span className="status-local-label">本机</span>
    </div>
  </div>;
} );

export function StatusHourNotification({detail,onClose,motion}:{detail:StatusHourDetail;onClose:()=>void;motion:boolean}) {
  const banner = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!motion) return;
    // Replay on selection, not on the status page's one-second clock tick.
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const entry = banner.current?.animate?.(reduced ? [{ opacity: .55 }, { opacity: 1 }] : [
      { opacity: 0, transform: 'translateY(-24px) scale(.98)' },
      { opacity: 1, transform: 'translateY(2px) scale(1)', offset: .76 },
      { opacity: 1, transform: 'translateY(0) scale(1)' },
    ], { duration: reduced ? 180 : 320, easing: 'cubic-bezier(.22,.68,.32,1)' });
    return () => entry?.cancel();
  }, [detail, motion]);
  useEffect(()=>{
    const dismiss=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!event.defaultPrevented) onClose();};
    window.addEventListener('keydown',dismiss);
    return ()=>window.removeEventListener('keydown',dismiss);
  },[onClose]);
  return createPortal(
    <section ref={banner} className="status-hour-notification" aria-label="小时检测详情">
      <div className="status-hour-notification-head">
        <Bell size={16} aria-hidden="true" />
        <span>小时检测详情</span>
        <button type="button" onClick={onClose} aria-label="关闭小时检测详情"><X size={18} aria-hidden="true" /></button>
      </div>
      <div aria-live="polite" aria-atomic="true">
        <h2>{detail.name}</h2>
        <p>{detail.time}</p>
        <dl>{detail.rows.map(row=><div key={row.label}>
          <dt><i aria-hidden="true" className={'status-latency-'+row.band}/>{row.label}</dt>
          <dd>{row.text}</dd>
        </div>)}</dl>
      </div>
    </section>,
    document.body
  );
}