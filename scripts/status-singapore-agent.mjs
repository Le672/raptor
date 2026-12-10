import { STATUS_TARGETS } from '../src/lib/status.ts';
import { checkService } from '../functions/api/status.ts';
import { checkSnapshots, signReport, signSample } from '../vps-content/status-regional.mjs';
import { readFileSync } from 'node:fs';

const key=process.env.STATUS_SINGAPORE_KEY;
const identity=process.env.STATUS_SINGAPORE_IDENTITY
  ? readFileSync(process.env.STATUS_SINGAPORE_IDENTITY,'utf8') : null;
if(!identity&&(!key||key.length<32)) throw new Error('Missing Singapore probe identity');
const endpoint='https://status.yukino.bond/api/nodes/singapore/report';
const targets=[...STATUS_TARGETS,{name:'状态页外部访问',url:'https://status.yukino.bond/'}];
let lastFreshness=0, snapshots={};
async function run() {
  const checkedAt=new Date().toISOString();
  const queue=[...new Map(targets.map(t=>[t.url,t])).values()], services=[];
  const freshness=Date.now()-lastFreshness>=3600000
    ? checkSnapshots().then(x=>{snapshots=x;lastFreshness=Date.now();})
    : Promise.resolve();
  await Promise.all([...Array.from({length:8},async()=>{while(queue.length) {
    const {url,state,code,latency}=await checkService(queue.shift());
    services.push({url,state,code,latency});
  }}),freshness]);
  const body=JSON.stringify({checkedAt,services,snapshots});
  const time=Date.now();
  const signature=identity ? signReport(identity,time,body) : await signSample(key,time,body);
  const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json','x-probe-time':String(time),'x-probe-signature':signature},body,redirect:'error',signal:AbortSignal.timeout(15000)});
  await response.body?.cancel();
  if(!response.ok) throw new Error('Receiver HTTP '+response.status);
  console.log(checkedAt,'Singapore:',services.length,'checks reported');
}
while(true) {
  const start=Date.now();
  try {await run();} catch(e) {console.warn(new Date().toISOString(), e.message);}
  if(process.argv.includes('--once')) break;
  await new Promise(r=>setTimeout(r,Math.max(1000,180000-(Date.now()-start))));
}