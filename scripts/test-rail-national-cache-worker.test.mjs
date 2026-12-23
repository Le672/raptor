import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {transform} from 'esbuild';
import {Miniflare,Response as WorkerResponse} from 'miniflare';
const source=await readFile(new URL('../functions/api/rail-national.ts',import.meta.url),'utf8');
const js=(await transform(source,{loader:'ts',format:'esm'})).code+'\nexport default {fetch(request,env,ctx){return onRequestGet({request,waitUntil:p=>ctx.waitUntil(p)})}};';
const root='https://raw.githubusercontent.com/Le672/raptor/',manifest=root+'rail-national-data/manifest.json';
const a=process.env.RAIL_CACHE_TEST_PAYLOAD?await readFile(process.env.RAIL_CACHE_TEST_PAYLOAD):Buffer.from('{"schema":1,"paths":[[[1,2],[3,4]]]}'),b=Buffer.from('{"schema":1,"paths":[[[4,3],[2,1]]]}');
const version=(char,body)=>({commit:char.repeat(40),sha256:createHash('sha256').update(body).digest('hex'),bytes:body.length,feedDate:'2026-12-23',publishedAt:new Date().toISOString()});
test('actual workerd validates/cache stores only authentic current body and changes versions',async t=>{
 const v1=version('a',a),v2=version('b',b),bad=version('c',a);let selected=v1,previous=null,requests=[];
 const routes=new Map([[root+v1.commit+'/schedule.json',a],[root+v2.commit+'/schedule.json',b],[root+bad.commit+'/schedule.json',b],[root+'rail-national-data/schedule.json',b]]);
 const mf=new Miniflare({modules:true,script:js,compatibilityDate:'2026-07-01',cf:false,outboundService:async request=>{
   requests.push(request.url);
   if(request.url===manifest)return WorkerResponse.json({schema:1,current:selected,previous,checkedAt:new Date().toISOString()});
   const data=routes.get(request.url);return data?new WorkerResponse(data):new WorkerResponse('',{status:404});
 }});
 t.after(()=>mf.dispose());
 const url='http://localhost/api/rail-national';
 let response=await mf.dispatchFetch(url);assert.equal(response.status,200);assert.equal(response.headers.get('x-rail-cache'),'MISS');assert.deepEqual(Buffer.from(await response.arrayBuffer()),a);
 // waitUntil stores the verified response asynchronously. Poll only this local
 // simulated cache; no network calls or production requests.
 for(let i=0;i<20;i++){
    const cache=await (await mf.getCaches()).default.match('http://localhost/api/.rail-national-immutable/'+v1.sha256);
    if(cache){assert.deepEqual(Buffer.from(await cache.arrayBuffer()),a);break;}
    await new Promise(r=>setTimeout(r,10));
 }
 response=await mf.dispatchFetch(url);assert.equal(response.status,200);assert.equal(response.headers.get('x-rail-cache'),'HIT');assert.deepEqual(Buffer.from(await response.arrayBuffer()),a);
 assert.equal(requests.filter(x=>x===root+v1.commit+'/schedule.json').length,1);
 response=await mf.dispatchFetch(url,{headers:{"If-None-Match":'W/"'+v1.sha256+'"'}});assert.equal(response.status,304);
 response=await mf.dispatchFetch(url,{headers:{"If-None-Match":'"old", W/"'+v1.sha256+'"'}});assert.equal(response.status,304);
 response=await mf.dispatchFetch(url,{headers:{"If-None-Match":"*"}});assert.equal(response.status,304);

 selected=v2;previous=v1;response=await mf.dispatchFetch(url);assert.equal(response.status,200);assert.deepEqual(Buffer.from(await response.arrayBuffer()),b);
 // New digest, but wrong transport bytes: fail, never give previous.
 const bogus={...bad,sha256:'f'.repeat(64)};selected=bogus;previous=v2;response=await mf.dispatchFetch(url);assert.equal(response.status,503);
});
