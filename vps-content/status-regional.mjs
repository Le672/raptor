import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
const enc = new TextEncoder();
export function signReport(privatePem,time,body){
  return sign(null,Buffer.from(time+'\n'+body),createPrivateKey(privatePem)).toString('hex');
}
export function verifyReport(publicDer,time,body,signature,now=Date.now()){
  if(!Number.isSafeInteger(time)||Math.abs(now-time)>300000||!/^[0-9a-f]{128}$/.test(signature||'')) return false;
  try {
    const key=createPublicKey({key:Buffer.from(publicDer,'base64'),format:'der',type:'spki'});
    return key.asymmetricKeyType==='ed25519'&&verify(null,Buffer.from(time+'\n'+body),key,Buffer.from(signature,'hex'));
  }catch{return false;}
}
export const MAX_SAMPLE = 32768;
const DAY = 86400000;
const allowed = ['reachable','error','unknown'];
const ids = ['rail-map','rail-national','f1'];
const utc8 = t => new Date(t + 8 * 3600000).toISOString().slice(0,10);
const iso = n => Number.isFinite(n) ? new Date(n).toISOString() : null;
export const snapshotLabels = {'rail-map':'CR 地图快照','rail-national':'全国时刻表','f1':'F1 数据'};
export async function signSample(secret, time, body) {
  const key = await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const signature = await crypto.subtle.sign('HMAC',key,enc.encode(time + '\n' + body));
  return Array.from(new Uint8Array(signature), b=>b.toString(16).padStart(2,'0')).join('');
}
export async function verifySample(secret,time,body,signature,now=Date.now()) {
  if (typeof secret !== 'string' || secret.length < 32 || !Number.isSafeInteger(time) ||
      Math.abs(now-time)>300000 || !/^[0-9a-f]{64}$/.test(signature || '')) return false;
  const key = await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  return crypto.subtle.verify('HMAC',key,Uint8Array.from(signature.match(/../g),x=>parseInt(x,16)),enc.encode(time+'\n'+body));
}
export async function readBounded(body,limit) {
  if (!body) throw new Error('Missing body');
  const reader=body.getReader(), decoder=new TextDecoder('utf-8',{fatal:true});
  let size=0, out='';
  try { for (;;) {
    const {value,done}=await reader.read();
    if(done) return out+decoder.decode();
    size += value.byteLength;
    if(size>limit) throw new RangeError('Payload too large');
    out+=decoder.decode(value,{stream:true});
  }} catch(error){await reader.cancel().catch(()=>{});throw error;}
  finally {reader.releaseLock();}
}
export function nextIncident(old,state,now) {
  if(state==='reachable') return {count:0,open:false,openedAt:null,recoveredAt:old?.open ? now : old?.recoveredAt ?? null};
  const count=(old?.count ?? 0)+1;
  return {count,open:count>=3,openedAt:count>=3 ? old?.openedAt ?? now : null,recoveredAt:old?.recoveredAt ?? null};
}
export function nodeHealth(data,now=Date.now()) {
  return !Number.isSafeInteger(data?.receivedAt) ? 'missing' : now-data.receivedAt>2700000 ? 'stale' : 'current';
}
export function classifySnapshot(id,value,now=Date.now()) {
  const result=(state,version)=>({state,version,checkedAt:iso(now)});
  if(!value || typeof value!=='object' || value.error) return result('unknown',null);
  if(id==='rail-map'){
    const date=Date.parse(value.snapshotAt);
    if(!Number.isFinite(date)||date>now+60000) return result('unknown',null);
    return result(now-date>14*DAY?'stale':'current',iso(date));
  }
  if(id==='rail-national'){
    if(!Array.isArray(value.days)||!value.days.length) return result('unknown',null);
    const dates=value.days.filter(row=>Array.isArray(row)&&/^\d{4}-\d{2}-\d{2}$/.test(row[0])).sort((a,b)=>a[0].localeCompare(b[0]));
    const today=dates.find(x=>x[0]===utc8(now));
    return result(today?.[1]>=5500?'current':'stale',dates.at(-1)?.[0] ?? null);
  }
  if(id==='f1'){
    const date=Date.parse(value.fetchedAt);
    if(!Number.isFinite(date)||date>now+60000||!Array.isArray(value.races)||!value.races.length) return result('unknown',null);
    return result(value.stale || (Array.isArray(value.errors)&&value.errors.length) || now-date>2*DAY?'stale':'current',iso(date));
  }
  return result('unknown',null);
}
export async function checkSnapshots(fetcher=fetch,now=Date.now()) {
  const checks=[
    ['rail-map','https://cr.yukino.bond/rail-network/manifest.json',1048576],
    ['rail-national','https://cr.yukino.bond/api/rail-national',16777216],
    ['f1','https://f1.yukino.bond/api/f1?action=season',2097152],
  ];
  return Object.fromEntries(await Promise.all(checks.map(async ([id,url,limit])=>{
    let body;
    try {
      const res=await fetcher(url,{signal:AbortSignal.timeout(25000),redirect:'error',headers:{Accept:'application/json'}});
      if(!res.ok||!res.headers.get('content-type')?.includes('application/json')){await res.body?.cancel();throw new Error('Invalid response');}
      body=JSON.parse(await readBounded(res.body,limit));
    } catch { body=null; }
    return [id,classifySnapshot(id,body,now)];
  })));
}
export function validateReport(value, targets, now=Date.now()) {
  const when=Date.parse(value?.checkedAt);
  if(!Number.isFinite(when)||when>now+60000||now-when>300000||!Array.isArray(value?.services)||value.services.length<1||value.services.length>targets.length) return null;
  const targetsByUrl=new Map(targets.map(t=>[t.url,t])), used=new Set();
  const services=[];
  for(const item of value.services){
    const t=targetsByUrl.get(item?.url);
    if(!t||used.has(t.url)||!allowed.includes(item.state)||!Number.isInteger(item.latency)||item.latency<0||item.latency>120000||
        (item.code!==null&&(!Number.isInteger(item.code)||item.code<100||item.code>599))) return null;
    used.add(t.url);
    services.push({url:t.url,name:t.name,state:item.state,latency:item.latency,code:item.code});
  }
  const snapshots={};
  for(const id of ids){
    const s=value.snapshots?.[id], dt=Date.parse(s?.checkedAt);
    if(s&&['current','stale','unknown'].includes(s.state)&&Number.isFinite(dt)&&dt<=now+60000&&now-dt<7200000&&
      (s.version===null||typeof s.version==='string'&&/^\d{4}-\d\d-\d\d(?:T[\d:.]+Z)?$/.test(s.version))) snapshots[id]={state:s.state,version:s.version,checkedAt:iso(dt)};
  }
  return {checkedAt:iso(when),services,snapshots};
}