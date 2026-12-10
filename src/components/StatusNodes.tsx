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
export function countNodeServices(services:readonly TargetCheck[]){
  const distinct=new Map<string,TargetCheck>();
  const severity={reachable:0,unknown:1,error:2};
  const incidents=new Set<string>();
  for(const service of services){
    const prior=distinct.get(service.url);
    if(!prior||severity[service.state]>severity[prior.state]) distinct.set(service.url,service);
    if(service.incident?.open) incidents.add(service.url);
  }
  const counts={total:distinct.size,reachable:0,error:0,unknown:0,incidents:incidents.size};
  for(const check of distinct.values()) counts[check.state]++;
  return counts;
}
export function StatusNodesPanel({result,unavailable}:{result:ProbeNode[]; unavailable:boolean}) {
  return <section aria-label="全站检测摘要" className="portal-card glass-panel rounded-3xl p-5">
    <h2 className="text-xl font-semibold">全站检测摘要</h2>
    <p className="mt-2 text-xs leading-6 text-stone-500">汇总下方所有公开服务；连续三次检测失败才标记为持续异常。未收到节点报告不等于服务故障。</p>
    {unavailable&&<p role="status" className="mt-2 text-xs text-amber-700">暂时无法读取新报告{result.length?'，显示上次结果。':'。'}</p>}
    <div className="mt-3 divide-y divide-stone-200/60">
      {nodes.map(({id,name})=>{
        const region=result.find(n=>n.id===id);
        const totals=countNodeServices(region?.services??[]);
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
        </article>;
      })}
    </div>
    <details className="mt-2 rounded-xl border border-stone-200/60 px-3 py-2">
      <summary className="cursor-pointer text-sm font-medium">数据快照验收（3 项）</summary>
      <p className="mt-2 text-xs text-stone-500">这三项单独检查数据版本与覆盖范围，不代表全站检测清单。</p>
      <div className="pt-1">{inputs.map(([key,title])=><div key={key} className="grid gap-1 border-t border-stone-200/60 py-2 text-xs sm:grid-cols-3 sm:items-center">
        <span className="font-medium">{title}</span>
        {nodes.map(({id,name})=>{
          const region=result.find(n=>n.id===id), snapshot=region?.snapshots[key];
          return <span key={id} className="min-w-0"><span className="text-stone-500">{name}：</span><span className={snapshot ? style[snapshot.state] : 'text-stone-500'}>
            {snapshot&&region?.health==='current'?`${label[snapshot.state]}${snapshot.version?' · '+snapshot.version.slice(0,10):''}`:'暂无当前结果'}
          </span></span>;
        })}
      </div>)}</div>
    </details>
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