import { canonicalPageUrl } from '../speed/src/site-routing.mjs';
import { onRequestGet } from '../functions/api/status.ts';
import { STATUS_TARGETS } from '../src/lib/status.ts';
import { checkSnapshots, MAX_SAMPLE, nextIncident, nodeHealth, readBounded, validateReport, verifyReport, verifySample } from './status-regional.mjs';
const regionTargets=STATUS_TARGETS;
const keyFor = node => 'status:node:' + node;
let singaporeWrites=Promise.resolve();
async function ingest(request, env) {
  if(!env.STATUS_SINGAPORE_PUBLIC_KEY && typeof env.STATUS_SINGAPORE_KEY!=='string') return new Response(null,{status:503});
  const time=Number(request.headers.get('x-probe-time'));
  const signature=request.headers.get('x-probe-signature');
  if(!Number.isSafeInteger(time)||Math.abs(Date.now()-time)>300000||!signature) return new Response(null,{status:401});
  let text;
  try { text=await readBounded(request.body,MAX_SAMPLE); } catch {return new Response(null,{status:413});}
  const signed=env.STATUS_SINGAPORE_PUBLIC_KEY
    ? verifyReport(env.STATUS_SINGAPORE_PUBLIC_KEY,time,text,signature)
    : await verifySample(env.STATUS_SINGAPORE_KEY,time,text,signature);
  if(!signed) return new Response(null,{status:401});
  let body;
  try {body=validateReport(JSON.parse(text),regionTargets);} catch {body=null;}
  if(!body) return new Response(null,{status:400});
  const update=singaporeWrites.then(async()=>{
    const previous=await env.STATUS_STORAGE.get(keyFor('singapore'),'json');
    if(previous && (time<=previous.signedAt || Date.parse(body.checkedAt)<=Date.parse(previous.checkedAt))) return new Response(null,{status:409});
    await saveNode(env,'singapore',body,previous,time);
    return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});
  });
  singaporeWrites=update.catch(()=>{});
  return update;
}
function regionHourKey(node,hour){return 'status:regionhour:'+node+':'+hour;}
async function saveRegionHour(env,node,report) {
  const hour=Math.floor(Date.parse(report.checkedAt)/3600000)*3600000;
  const key=regionHourKey(node,hour), past=await env.STATUS_STORAGE.get(key,'json');
  const entries=past?.entries??{};
  const severity={reachable:0,unknown:1,error:2};
  const used=new Set();
  for(const s of report.services){
    if(used.has(s.url)) continue;
    used.add(s.url);
    const [old,sum,count]=entries[s.url]??[s.state,0,0];
    const worst=severity[s.state]>severity[old]?s.state:old;
    const known=s.state==='reachable'&&Number.isFinite(s.latency);
    entries[s.url]=[worst,sum+(known?s.latency:0),count+(known?1:0)];
  }
  await env.STATUS_STORAGE.put(key,JSON.stringify({hour,entries}),{expirationTtl:7*86400});
}
async function regionalHistory(env) {
  const end=Math.floor(Date.now()/3600000)*3600000;
  const [singapore,canada]=await Promise.all(['singapore','canada'].map(id=>Promise.all(
    Array.from({length:72},(_,i)=>env.STATUS_STORAGE.get(regionHourKey(id,end-(71-i)*3600000),'json'))
  )));
  return Response.json({end,singapore,canada},{headers:{'Access-Control-Allow-Origin':'*','Cache-Control':'public, max-age=60'}});
}
async function saveNode(env,node,report,previous,signedAt) {
  const now=Date.now(), incidents={};
  for(const service of report.services) incidents[service.url]=nextIncident(previous?.incidents?.[service.url],service.state,now);
  try { await saveRegionHour(env,node,report); } catch (e) { console.warn('Regional history sample failed',e.name); }
  await env.STATUS_STORAGE.put(keyFor(node),JSON.stringify({...report,receivedAt:now,incidents,signedAt}),{expirationTtl:2592000});
}
async function nodeResults(env) {
  const nodes=await Promise.all(['singapore','canada'].map(async id=>{
    const stored=await env.STATUS_STORAGE.get(keyFor(id),'json');
    if(!stored) return {id,health:'missing',checkedAt:null,services:[],snapshots:{}};
    return {id,health:nodeHealth(stored),checkedAt:stored.checkedAt,snapshots:stored.snapshots,
      services:stored.services.map(s=>({...s,incident:stored.incidents?.[s.url]}))};
  }));
  return Response.json({nodes},{headers:{'Access-Control-Allow-Origin':'*','Cache-Control':'public, max-age=30'}});
}
async function recordCanada(env, report) {
  const previous=await env.STATUS_STORAGE.get(keyFor('canada'),'json');
  if(previous?.checkedAt===report.checkedAt) return;
  const snapshots=previous?.snapshots?.f1 && Date.now()-Date.parse(previous.snapshots.f1.checkedAt)<3600000
    ? previous.snapshots : await checkSnapshots();
  const services=report.services.map(({name,url,state,code,latency})=>({name,url,state,code,latency}));
  await saveNode(env,'canada',{checkedAt:report.checkedAt,services,snapshots},previous,null);
}

async function sample(env) {
  const response = await onRequestGet();
  const report = await response.clone().json();
  await env.STATUS_STORAGE.put("status:latest", JSON.stringify(report), { expirationTtl: 86400 });
  const hour = Math.floor(Date.parse(report.checkedAt) / 3600000) * 3600000;
  const key = 'status:hour:' + hour;
  const old = await env.STATUS_STORAGE.get(key, 'json');
  const severity = { reachable: 0, unknown: 1, error: 2 };
  const states = old?.states || {};
  for (const service of report.services) {
    const previous = states[service.url];
    if (!previous || severity[service.state] > severity[previous]) states[service.url] = service.state;
  }
  await env.STATUS_STORAGE.put(key, JSON.stringify({ hour, states }), { expirationTtl: 91 * 86400 });
  try { await recordCanada(env, report); } catch (error) { console.warn('Canada node sampling failed', error.name); }
  return response;
}
export default { async fetch(request, env) {
  const url = new URL(request.url);
  if (url.pathname === '/api/region-history' && request.method === 'GET') return regionalHistory(env);
  if (url.pathname === '/api/nodes' && request.method === 'GET') return nodeResults(env);
  if (url.pathname === '/api/nodes/singapore/report' && request.method === 'POST') return ingest(request, env);
  if (url.pathname === '/api/status' && request.method === 'GET') {
    const report = await env.STATUS_STORAGE.get('status:latest', 'json');
    if (!report) return Response.json({error:'等待首次定时检测，请稍后刷新。'}, {status:503,headers:{'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'}});
    return Response.json(report,{headers:{'Access-Control-Allow-Origin':'*','Cache-Control':'public, max-age=60'}});
  }
  if (url.pathname === '/api/history' && request.method === 'GET') {
    const end = Math.floor(Date.now() / 3600000) * 3600000;
    const hours = await Promise.all(Array.from({ length: 72 }, (_, i) => env.STATUS_STORAGE.get('status:hour:' + (end - (71 - i) * 3600000), 'json')));
    return Response.json({ end, hours }, { headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=60' } });
  }
  if (url.pathname.startsWith('/api/')) return Response.json({ error: '此状态站独立提供检测，不依赖主站账户服务。' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  const target = ['GET', 'HEAD'].includes(request.method) && canonicalPageUrl(url.href);
  if (target && target !== url.href && new URL(target).hostname !== 'speed.yukino.bond') {
    return new Response(null, { status: 308, headers: { Location: target, 'Cache-Control': 'public, max-age=300' } });
  }
  let result = await env.ASSETS.fetch(request);
  if (result.status === 404 && ['GET', 'HEAD'].includes(request.method) && !/\.[\w]+$/.test(url.pathname)) result = await env.ASSETS.fetch(new Request(new URL('/', url), request));
  const headers = new Headers(result.headers);
  headers.set('X-Frame-Options', 'DENY'); headers.set('Referrer-Policy', 'no-referrer');
  return new Response(result.body, { status: result.status, headers });
}, async scheduled(_event, env) { await sample(env); } };
