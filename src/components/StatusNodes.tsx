import { STATUS_TARGETS } from "../lib/status";
import { useEffect, useState } from 'react';
import type { TimelineSample } from '@/lib/status-timeline';
type TargetCheck = {url:string; name:string; state:'reachable'|'error'|'unknown'; latency:number; code:number|null; incident?:{open:boolean; recoveredAt:number|null}};
type Snapshot = {state:'current'|'stale'|'unknown'; version:string|null; checkedAt:string};
type ProbeNode = {id:'singapore'|'canada'; health:'current'|'stale'|'missing'; checkedAt:string|null; services:TargetCheck[]; snapshots:Record<string,Snapshot>};
const nodes = [{id:'singapore',name:'新加坡节点'},{id:'canada',name:'加拿大节点'}] as const;
const label = {reachable:'可访问',error:'返回错误',unknown:'暂未确认'};
const style = {reachable:'text-emerald-700 dark:text-emerald-300',error:'text-red-700 dark:text-red-300',unknown:'text-amber-700 dark:text-amber-300',stale:'text-amber-700 dark:text-amber-300'};
export function useStatusNodes() {
  const [result,setResult]=useState<ProbeNode[]>([]);
  const [unavailable,setUnavailable]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    const refresh=async()=>{
      try{
        const response=await fetch('https://status.yukino.bond/api/nodes',{credentials:'omit',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(12000)])});
        if(!response.ok) throw new Error();
        const body=await response.json();
        if(!Array.isArray(body.nodes)) throw new Error();
        if(!controller.signal.aborted){setResult(body.nodes);setUnavailable(false);}
      }catch{if(!controller.signal.aborted) setUnavailable(true);}
    };
    void refresh();
    const timer=setInterval(refresh,60000);
    return ()=>{controller.abort();clearInterval(timer);};
  },[]);
  return {result,unavailable};
}
const severity={reachable:0,opaque:0,unknown:1,error:2} as const;
const delay=(sample:TimelineSample)=>typeof sample.latency==='number'&&Number.isFinite(sample.latency)&&sample.latency>=0?sample.latency:-1;
const worstFirst=(a:TimelineSample,b:TimelineSample)=>severity[b.state]-severity[a.state]||delay(b)-delay(a);

function nodeServices(services:readonly TargetCheck[]){
  const distinct=new Map<string,TargetCheck>();
  const incidents=new Set<string>();
  for(const service of services){
    const prior=distinct.get(service.url);
    if(!prior||worstFirst(service,prior)<0) distinct.set(service.url,service);
    if(service.incident?.open) incidents.add(service.url);
  }
  return {distinct,incidents};
}

export function indexStatusResults(local:Readonly<Record<string,{sample:TimelineSample}>>,regions:readonly ProbeNode[],{confirmedLocalOnly=false}:{confirmedLocalOnly?:boolean}={}){
  const regionalChecks=new Map<string,{sample:TargetCheck;source:string}>();
  for(const {id,health,services:checks} of regions){
    if(health!=='current') continue;
    for(const check of checks){
      const prior=regionalChecks.get(check.url);
      if(!prior||worstFirst(check,prior.sample)<0) regionalChecks.set(check.url,{sample:check,source:nodes.find(node=>node.id===id)?.name??'区域节点'});
    }
  }
  return (service:TimelineSample&{url:string})=>{
    const localSample=local[service.url]?.sample;
    return localSample && (!confirmedLocalOnly || localSample.state==='reachable' || localSample.state==='error')
      ? {sample:localSample,source:'本机'}
      : regionalChecks.get(service.url) ?? {sample:service,source:'站点报告'};
  };
}

export function sortServicesByResult<T extends TimelineSample&{url:string}>(services:readonly T[],local:Readonly<Record<string,{sample:TimelineSample}>>,regions:readonly ProbeNode[]){
  const result=indexStatusResults(local,regions);
  return [...services].sort((a,b)=>worstFirst(result(a).sample,result(b).sample));
}

export function countNodeServices(services:readonly TargetCheck[]){
  const {distinct,incidents}=nodeServices(services);
  const counts={total:distinct.size,reachable:0,error:0,unknown:0,incidents:incidents.size};
  for(const check of distinct.values()) counts[check.state]++;
  return counts;
}

function NodeIssues({nodeName,services,stale}:{nodeName:string;services:readonly TargetCheck[];stale:boolean}){
  const {distinct,incidents}=nodeServices(services);
  const issues=[...distinct.values()].filter(service=>service.state!=='reachable'||incidents.has(service.url)).sort(worstFirst);
  if(!issues.length) return null;
  return <details className="min-w-0 rounded-xl border border-stone-200/60 px-3 py-2 sm:col-span-3">
    <summary className="cursor-pointer text-xs font-medium">查看{nodeName}的问题（{issues.length} 项）</summary>
    {stale&&<p className="mt-2 text-xs text-amber-700">这份记录已过期，仅供参考。</p>}
    <ul className="mt-2 divide-y divide-stone-200/60">{issues.map(service=><li key={service.url} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2 text-xs">
      <span className="min-w-0 break-words font-medium">{service.name}</span>
      <span className={style[service.state]}>{label[service.state]}{incidents.has(service.url)?' · 持续异常':''}{delay(service)>=0?' · '+service.latency+' ms':''}</span>
    </li>)}</ul>
  </details>;
}

type LocalSummaryPoint = {checkedAt:number; sample:TimelineSample};
function LocalSummary({points,targets,running}:{points:Readonly<Record<string,LocalSummaryPoint>>;targets:readonly {url:string;name:string}[];running:boolean}) {
  const checks=[...new Map(targets.map(target=>[target.url,target])).values()].flatMap(target=>{
    const point=points[target.url];
    return point&&Number.isFinite(point.checkedAt)&&point.sample&&point.sample.state in severity?[{...target,...point}]:[];
  });
  const count=(state:TimelineSample['state'])=>checks.filter(check=>check.sample.state===state).length;
  const checkedAt=checks.length?new Date(Math.max(...checks.map(check=>check.checkedAt))).toISOString():null;
  const issues:TargetCheck[]=checks.filter(check=>check.sample.state==='error'||check.sample.state==='unknown').map(check=>({
    url:check.url,name:check.name,state:check.sample.state as 'error'|'unknown',latency:check.sample.latency??-1,code:null,
  }));
  return <article className="grid min-w-0 gap-x-4 gap-y-1 py-3 text-sm sm:grid-cols-[auto_1fr_auto] sm:items-start">
    <h3 className="font-medium">本机摘要</h3>
    {checks.length?<div className="flex flex-wrap gap-x-3 gap-y-1">
      <span className="font-medium">已检测 {checks.length} 项</span>
      <span className={style.reachable}>{count('reachable')} 可访问</span>
      <span className={style.error}>{count('error')} 返回错误</span>
      <span className={style.unknown}>{count('unknown')} 暂未确认</span>
      {count('opaque')>0&&<span className="text-stone-500">{count('opaque')} 已响应（状态不可读）</span>}
    </div>:<span className="text-stone-500">尚未测速，点击「重新检测」开始</span>}
    {checkedAt&&<time className="text-xs text-stone-500" dateTime={checkedAt}>最近测速：{new Date(checkedAt).toLocaleString('zh-CN')}</time>}
    {running&&<p role="status" className="text-xs text-stone-500 sm:col-span-full">本机测速中，完成后更新摘要。</p>}
    <NodeIssues nodeName="本机" services={issues} stale={false}/>
  </article>;
}

export function StatusNodesPanel({result,unavailable,localPoints={},localTargets=STATUS_TARGETS,localRunning=false}:{result:ProbeNode[]; unavailable:boolean;localPoints?:Readonly<Record<string,LocalSummaryPoint>>;localTargets?:readonly {url:string;name:string}[];localRunning?:boolean}) {
  return <section aria-label="全站检测摘要" className="portal-card glass-panel rounded-3xl p-5">
    <h2 className="text-xl font-semibold">全站检测摘要</h2>
    <p className="mt-2 text-xs leading-6 text-stone-500">汇总本机、新加坡与加拿大的检测结果。本机结果仅保存在当前浏览器；远程节点连续三次检测失败才标记为持续异常，未收到报告不等于服务故障。</p>
    {unavailable&&<p role="status" className="mt-2 text-xs text-amber-700">暂时无法读取新报告{result.length?'，显示上次结果。':'。'}</p>}
    <div className="mt-3 divide-y divide-stone-200/60">
      <LocalSummary points={localPoints} targets={localTargets} running={localRunning}/>
      {nodes.map(({id,name})=>{
        const region=result.find(n=>n.id===id);
        const totals=countNodeServices(region?.services??[]);
        const reported = new Set(region?.services.map(service => service.url));
        const missing = STATUS_TARGETS.filter(target => !reported.has(target.url));
        const have=region?.checkedAt&&totals.total>0;
        return <article key={id} className="grid gap-x-4 gap-y-1 py-3 text-sm sm:grid-cols-[auto_1fr_auto] sm:items-start">
          <h3 className="font-medium">{name}</h3>
          {have ? <div className="flex flex-wrap gap-x-3 gap-y-1">
            <span className="font-medium">已检测 {totals.total} 项</span>
            <span className={style.reachable}>{totals.reachable} 可访问</span>
            <span className={style.error}>{totals.error} 返回错误</span>
            <span className={style.unknown}>{totals.unknown} 暂未确认</span>
            {totals.incidents>0&&<span className={style.error}>{totals.incidents} 持续异常</span>}
            {region.health==='stale'&&<span className={style.stale}>结果已过期</span>}
          </div>:<span className="text-stone-500">等待首次上报</span>}
          {region?.checkedAt&&<time className="text-xs text-stone-500" dateTime={region.checkedAt}>{new Date(region.checkedAt).toLocaleString('zh-CN')}</time>}
          {have && missing.length > 0 && <details className="text-xs text-amber-700 sm:col-span-full">
            <summary className="cursor-pointer">本次报告缺少 {missing.length} 项检测，未计入故障</summary>
            <ul className="mt-2 list-disc pl-5">{missing.map(item => <li key={item.url}>{item.name}</li>)}</ul>
          </details>}
          {have&&<NodeIssues nodeName={name} services={region.services} stale={region.health!=='current'} />}
        </article>;
      })}
    </div>
  </section>;
}

export function RegionalCheckBadges({result,url}:{result:ProbeNode[];url:string}) {
  return <div className="mt-3 grid min-w-0 gap-2 sm:grid-cols-2">{nodes.map(({id,name})=>{
    const node=result.find(n=>n.id===id), service=node?.services.find(s=>s.url===url);
    const state=node?.health==='current'&&service ? service.state : null;
    return <p key={id} className="min-w-0 rounded-lg border border-stone-200/60 px-2 py-1 text-xs">
      {name}：<span className={state ? style[state] : 'text-stone-500'}>{state&&service ? `${label[state]} · ${service.latency} ms${service.incident?.open?' · 持续异常':service.incident?.recoveredAt&&Date.now()-service.incident.recoveredAt<3600000?' · 已恢复':''}` : node?.health==='stale' ? '结果过期' : '暂无结果'}</span>
    </p>;
  })}</div>;
}