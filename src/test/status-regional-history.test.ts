// @vitest-environment node
import { expect, it } from 'vitest';
import { generateKeyPairSync } from 'node:crypto';
import status from '../../vps-content/status-worker.mjs';
import { signReport } from '../../vps-content/status-regional.mjs';

it('keeps the worst regional state and preserves the average of real successful samples',async()=>{
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  const key=privateKey.export({format:'pem',type:'pkcs8'});
  const storage=new Map<string,unknown>();
  const env={STATUS_STORAGE:{get:async(k:string)=>storage.get(k),put:async(k:string,v:string)=>{storage.set(k,JSON.parse(v));}},
    STATUS_SINGAPORE_PUBLIC_KEY:publicKey.export({format:'der',type:'spki'}).toString('base64')};
  const base='https://status.yukino.bond', target='https://www.yukino.bond/';
  const now=Date.now(), hour=Math.floor(now/3600000)*3600000;
  for(const [idx,[state,latency]] of [['reachable',725],['reachable',1275],['error',38]].entries()){
    const time=now+idx;
    const payload=JSON.stringify({checkedAt:new Date(Math.max(hour,now)+idx).toISOString(),services:[{url:target,state,latency,code:state==='error'?502:200}],snapshots:{}});
    const post=new Request(base+'/api/nodes/singapore/report',{method:'POST',body:payload,headers:{'x-probe-time':String(time),'x-probe-signature':signReport(key,time,payload)}});
    expect((await status.fetch(post,env)).status).toBe(204);
  }
  const result=await (await status.fetch(new Request(base+'/api/region-history'),env)).json();
  expect(result.singapore).toHaveLength(72);
  expect(result.singapore.at(-1)?.entries?.[target]).toEqual(['error',2000,2]);
  expect(result.canada.every((entry:unknown)=>entry===null)).toBe(true);
});