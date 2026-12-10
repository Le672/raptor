import { useEffect, useState } from 'react';
type TargetCheck = {url:string; name:string; state:'reachable'|'error'|'unknown'; latency:number; code:number|null; incident?:{open:boolean; recoveredAt:number|null}};
type Snapshot = {state:'current'|'stale'|'unknown'; version:string|null; checkedAt:string};
type ProbeNode = {id:'singapore'|'canada'; health:'current'|'stale'|'missing'; checkedAt:string|null; services:TargetCheck[]; snapshots:Record<string,Snapshot>};
const nodes = [{id:'singapore',name:'新加坡节点'},{id:'canada',name:'加拿大节点'}] as const;
const inputs = [['rail-map','CR 地图快照'],['rail-national','全国时刻表'],['f1','F1 数据']] as const;
const label = {reachable:'可访问',error:'返回错误',unknown:'暂未确认',current:'已验证',stale:'数据偏旧或覆盖不足'};
const style = {reachable:'text-emerald-700 dark:text-emerald-300',error:'text-red-700 dark:text-red-300',unknown:'text-amber-700 dark:text-amber-300',current:'text-emerald-700 dark:text-emerald-300',stale:'text-amber-700 dark:text-amber-300'};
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
export function StatusNodesPanel({result,unavailable}:{result:ProbeNode[]; unavailable:boolean}) {
  return <section aria-label="区域节点检测" className="portal-card glass-panel rounded-3xl p-5">
    <h2 className="text-xl font-semibold">区域节点检测</h2>
    <p className="mt-2 text-xs leading-6 text-stone-500">两地独立检测，连续三次失败才标记异常；读不到节点报告不等于站点宕机。</p>
    {unavailable && <p role="status" className="mt-2 text-xs text-amber-700">暂时无法读取节点报告{result.length ? '，保留上次结果。' : '。'}</p>}
    <div className="mt-4 grid min-w-0 gap-3 sm:grid-cols-2">{nodes.map(({id,name})=>{
      const region=result.find(n=>n.id===id);
      const incidents=region?.services.filter(x=>x.incident?.open).length ?? 0;
      const site=region?.services.find(x=>x.url==='https://status.yukino.bond/');
      return <article key={id} className="min-w-0 rounded-2xl border border-stone-200/60 p-4">
        <h3 className="font-medium">{name}</h3>
        <p className="mt-2 text-xs text-stone-500">{region?.checkedAt ? new Date(region.checkedAt).toLocaleString('zh-CN') : '等待首次上报'}{region?.health==='stale' ? ' · 上报已过期' : ''}</p>
        {region?.health==='current' && <p className="mt-2 text-sm">连续异常 {incidents} 项{site ? ' · 状态页 ' + label[site.state] : ''}</p>}
        <dl className="mt-3 space-y-1 text-xs leading-6">{inputs.map(([key,title])=>{
          const snapshot=region?.snapshots[key];
          return <div key={key} className="flex flex-wrap justify-between gap-x-2"><dt>{title}</dt><dd className={snapshot ? style[snapshot.state] : 'text-stone-500'}>{snapshot && region?.health==='current' ? `${label[snapshot.state]}${snapshot.version ? ' · '+snapshot.version.slice(0,10) : ''}` : '暂无当前结果'}</dd></div>;
        })}</dl>
      </article>;
    })}</div>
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