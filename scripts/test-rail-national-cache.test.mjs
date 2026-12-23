import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {onRequestGet} from '../functions/api/rail-national.ts';
const root='https://raw.githubusercontent.com/Le672/raptor/',mutable=root+'rail-national-data/schedule.json',manifest=root+'rail-national-data/manifest.json';
const req=new Request('https://cr.yukino.bond/api/rail-national'),v1='a'.repeat(40),v2='b'.repeat(40),u1=root+v1+'/schedule.json',u2=root+v2+'/schedule.json';
const b1='{"schema":1,"paths":[[[1,2],[3,4]]]}',b2='{"schema":1,"paths":[[[4,3],[2,1]]]}';
const desc=(commit,body)=>({commit,sha256:createHash('sha256').update(body).digest('hex'),bytes:Buffer.byteLength(body),feedDate:'2026-12-23',publishedAt:new Date().toISOString()});
const d1=desc(v1,b1),d2=desc(v2,b2),m=(current,previous=null)=>({schema:1,current,previous,checkedAt:new Date().toISOString()});
function fixture(t){
 const calls=[],saved=new Map(),pending=[],routes=new Map(),origFetch=globalThis.fetch,origCaches=globalThis.caches;
 Object.defineProperty(globalThis,'caches',{value:{default:{async match(key){const x=saved.get(key.url);return x?new Response(x.body,{headers:x.headers}):undefined},async put(key,r){saved.set(key.url,{body:await r.arrayBuffer(),headers:new Headers(r.headers)})}}},configurable:true,writable:true});
 globalThis.fetch=async(url,opts={})=>{calls.push({url:String(url),opts});const x=routes.get(String(url));if(!x)throw Error('Unexpected upstream');return typeof x==='function'?x():new Response(x)};
 t.after(()=>{globalThis.fetch=origFetch;Object.defineProperty(globalThis,'caches',{value:origCaches,configurable:true,writable:true})});
 return {calls,saved,routes,setManifest(v){routes.set(manifest,JSON.stringify(v))},ctx:{request:req,waitUntil(p){pending.push(p)}},async settle(){await Promise.all(pending)}};
}
test('cold verifies and warm uses content-addressed cache',async t=>{
 const f=fixture(t);f.setManifest(m(d1));f.routes.set(u1,b1);let r=await onRequestGet(f.ctx);assert.equal(r.status,200);assert.equal(await r.text(),b1);assert.equal(r.headers.get('x-rail-cache'),'MISS');await f.settle();
 r=await onRequestGet(f.ctx);assert.equal(r.status,200);assert.equal(await r.text(),b1);assert.equal(r.headers.get('x-rail-cache'),'HIT');assert.equal(f.saved.size,1);
 assert.equal(f.calls.filter(x=>x.url===u1).length,1);assert.equal(f.calls.filter(x=>x.url===manifest).length,2);assert.equal(f.calls[0].opts.cf.cacheTtlByStatus['200-299'],60);
});
test('new version replaces current, 304 only for exact current ETag',async t=>{
 const f=fixture(t);f.setManifest(m(d1));f.routes.set(u1,b1);assert.equal(await(await onRequestGet(f.ctx)).text(),b1);await f.settle();
 f.setManifest(m(d2,d1));f.routes.set(u2,b2);const r=await onRequestGet(f.ctx);assert.equal(await r.text(),b2);await f.settle();assert.equal(f.saved.size,2);
 assert.equal(r.headers.get('etag'),'"'+d2.sha256+'"');const q=await onRequestGet({...f.ctx,request:new Request(req,{headers:{'If-None-Match':'"'+d2.sha256+'"'}})});assert.equal(q.status,304);
 const weak=await onRequestGet({...f.ctx,request:new Request(req,{headers:{'If-None-Match':'W/"'+d2.sha256+'"'}})});assert.equal(weak.status,304);
 const list=await onRequestGet({...f.ctx,request:new Request(req,{headers:{'If-None-Match':'W/"'+d1.sha256+'", W/"'+d2.sha256+'"'}})});assert.equal(list.status,304);
 const wildcard=await onRequestGet({...f.ctx,request:new Request(req,{headers:{'If-None-Match':'*'}})});assert.equal(wildcard.status,304);
 const malformed=await onRequestGet({...f.ctx,request:new Request(req,{headers:{'If-None-Match':'garbage, "'+d2.sha256+'"'}})});assert.equal(malformed.status,200);assert.equal(await malformed.text(),b2);

 const stale=await onRequestGet({...f.ctx,request:new Request(req,{headers:{'If-None-Match':'W/"'+d1.sha256+'"'}})});assert.equal(stale.status,200);assert.equal(await stale.text(),b2);
});
test('corrupt body never success or inserted into immutable cache',async t=>{
 const f=fixture(t);f.setManifest(m(d1));f.routes.set(u1,b2);f.routes.set(mutable,b2);assert.equal((await onRequestGet(f.ctx)).status,503);await f.settle();assert.equal(f.saved.size,0);
});
test('failed immutable may use same-hash current mutable',async t=>{
 const f=fixture(t);f.setManifest(m(d2,d1));f.routes.set(u2,()=>new Response('',{status:503}));f.routes.set(mutable,b2);const r=await onRequestGet(f.ctx);assert.equal(r.status,200);assert.equal(await r.text(),b2);await f.settle();assert.equal(f.calls.some(x=>x.url===u1),false);
});
test('failure with old mutable bytes refuses rollback',async t=>{
 const f=fixture(t);f.setManifest(m(d2,d1));f.routes.set(u2,()=>new Response('',{status:503}));f.routes.set(mutable,b1);f.routes.set(u1,b1);assert.equal((await onRequestGet(f.ctx)).status,503);await f.settle();assert.equal(f.saved.size,0);assert.equal(f.calls.some(x=>x.url===u1),false);
});
test('malformed, too large, time-invalid manifest or HTTP error fails safely',async t=>{
 const f=fixture(t);for(const value of [m({...d1,commit:'https://invalid.test'}),m({...d1,sha256:'fake'}),m({...d1,bytes:25*1024*1024}),{...m(d1),checkedAt:'2099-01-01T00:00:00Z'},{...m(d1),checkedAt:'2000-01-01T00:00:00Z'}]){f.setManifest(value);assert.equal((await onRequestGet(f.ctx)).status,503);}
 f.routes.set(manifest,()=>new Response('',{status:503}));assert.equal((await onRequestGet(f.ctx)).status,503);assert.equal(f.calls.every(x=>x.url===manifest),true);
});
test('manifest 404 legacy old-array compatibility only',async t=>{
 const f=fixture(t);f.routes.set(manifest,()=>new Response('',{status:404}));f.routes.set(mutable,b1);const r=await onRequestGet(f.ctx);assert.equal(r.status,200);assert.equal(await r.text(),b1);assert.equal(r.headers.get('x-rail-snapshot-status'),'legacy-unversioned');assert.equal(f.saved.size,0);
});
test('undeclared overlong stream and mismatched length rejected',async t=>{
 const f=fixture(t);f.setManifest(m(d1));f.routes.set(u1,()=>new Response(b1+'x',{headers:{'content-length':String(Buffer.byteLength(b1))}}));f.routes.set(mutable,b1+'x');assert.equal((await onRequestGet(f.ctx)).status,503);assert.equal(f.saved.size,0);
});
