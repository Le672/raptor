export type TimelineState = 'reachable'|'error'|'unknown'|'opaque';
export type TimelineSample = {state:TimelineState; latency:number|null};
export type RegionalHour = {hour:number; entries:Record<string,[TimelineState,number,number]>};
export type RegionalHistory = {end:number; singapore:(RegionalHour|null)[]; canada:(RegionalHour|null)[]};
export const HOUR=3_600_000;
export const hourOf=(time:number)=>Math.floor(time/HOUR)*HOUR;
export function latencyBand(sample:TimelineSample|null|undefined) {
  if(!sample) return 'missing';
  if(sample.state==='error') return 'error';
  if(sample.state==='unknown') return 'unknown';
  if(typeof sample.latency!=='number'||!Number.isFinite(sample.latency)) return 'no-latency';
  if(sample.latency<1000) return 'fast';
  if(sample.latency<2000) return 'fair';
  if(sample.latency<4000) return 'slow';
  return 'very-slow';
}
export function browserTargets(urls:readonly string[]) {
  return [...new Set(urls)].filter(value=>{
    try{
      const u=new URL(value);
      return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&
        (u.hostname==='yukino.bond'||u.hostname.endsWith('.yukino.bond')||
           u.hostname==='jm-api-yukino.3584643854.workers.dev');
    }catch{return false;}
  });
}
export async function runBrowserChecks(urls:readonly string[],onResult:(url:string,sample:TimelineSample)=>void,signal:AbortSignal,fetcher=fetch) {
  const todo=browserTargets(urls);
  let cursor=0;
  await Promise.all(Array.from({length:Math.min(todo.length,4)},async()=>{
    while(cursor<todo.length&&!signal.aborted){
      const url=todo[cursor++], start=performance.now();
      try{
        const timeout=new AbortController();
        const cancel=()=>timeout.abort();
        const timer=setTimeout(cancel,8000);
        signal.addEventListener('abort',cancel,{once:true});
        let response:Response;
        try{response=await fetcher(url,{method:'HEAD',mode:'no-cors',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:timeout.signal});}
        finally{clearTimeout(timer);signal.removeEventListener('abort',cancel);}
        if(signal.aborted) return;
        const latency=Math.max(0,Math.round(performance.now()-start));
        const expectedLogin=new URL(url).pathname==='/api/auth/access'&&response.status===401;
        const state=response.type==='opaque'?'opaque':response.ok||expectedLogin?'reachable':
          [403,405,429,501].includes(response.status)?'unknown':'error';
        onResult(url,{state,latency});
      }catch{if(!signal.aborted) onResult(url,{state:'unknown',latency:null});}
    }
  }));
}
export function regionalSample(hour:RegionalHour|null|undefined,url:string):TimelineSample|null{
  const t=hour?.entries?.[url];
  if(!Array.isArray(t)||!['reachable','error','unknown'].includes(t[0])) return null;
  return {state:t[0],latency:Number.isFinite(t[1])&&Number.isSafeInteger(t[2])&&t[2]>0?Math.round(t[1]/t[2]):null};
}