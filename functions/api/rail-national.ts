const ROOT = "https://raw.githubusercontent.com/Le672/raptor/";
const SNAPSHOT = ROOT + "rail-national-data/schedule.json";
const MANIFEST = ROOT + "rail-national-data/manifest.json";
const MAX_BYTES = 24 * 1024 * 1024;
const MANIFEST_TTL = 60;
const IMMUTABLE_TTL = 86400;
type Version = {commit:string; sha256:string; bytes:number; feedDate:string; publishedAt:string};
type Manifest = {schema:1; current:Version; previous:Version|null; checkedAt:string};
type Context = {request:Request; waitUntil(promise:Promise<unknown>):void};
type Cache = {match(request:Request):Promise<Response|undefined>; put(request:Request,response:Response):Promise<void>};

function timestamp(v:unknown):number {
  return typeof v==="string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(v) ? Date.parse(v) : NaN;
}
function validVersion(v:unknown):v is Version {
  if (!v || typeof v!=="object") return false;
  const a=v as Version;
  return typeof a.commit==="string" && /^[0-9a-f]{40}$/.test(a.commit) &&
    typeof a.sha256==="string" && /^[0-9a-f]{64}$/.test(a.sha256) &&
    Number.isInteger(a.bytes) && a.bytes>0 && a.bytes<=MAX_BYTES &&
    typeof a.feedDate==="string" && /^\d{4}-\d{2}-\d{2}$/.test(a.feedDate) &&
    Number.isFinite(Date.parse(a.feedDate)) && new Date(a.feedDate).toISOString().slice(0,10)===a.feedDate &&
    Number.isFinite(timestamp(a.publishedAt)) && timestamp(a.publishedAt)<=Date.now()+120000;
}
function parseManifest(v:unknown):Manifest {
  if(!v||typeof v!=="object")throw Error("invalid manifest");
  const a=v as Manifest, checked=timestamp(a.checkedAt);
  if(a.schema!==1||!validVersion(a.current)||(a.previous!==null&&!validVersion(a.previous))||
    !Number.isFinite(checked)||checked>Date.now()+120000||Date.now()-checked>12*3600000||
    timestamp(a.current.publishedAt)>checked+120000||
    (a.previous&&(a.previous.feedDate>a.current.feedDate||timestamp(a.previous.publishedAt)>timestamp(a.current.publishedAt))))
    throw Error("invalid or stale timetable manifest");
  return a;
}
// Verify decoded actual bytes, not a possibly compressed Content-Length.
async function readBody(source:Response,limit:number,expected?:number):Promise<Uint8Array> {
  if(!source.ok||!source.body)throw Error("snapshot unavailable");
  const declared=source.headers.get("content-length");
  if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>limit)){
    await source.body.cancel();throw Error("snapshot too large");
  }
  const reader=source.body.getReader(),result=expected===undefined?null:new Uint8Array(expected);
  const chunks:Uint8Array[]=[];let count=0;
  try {
    while(true){
      const {done,value}=await reader.read();if(done)break;
      if(!value||count+value.byteLength>limit||(expected!==undefined&&count+value.byteLength>expected)){
        await reader.cancel();throw Error("wrong body length");
      }
      if(result)result.set(value,count);else chunks.push(value);count+=value.byteLength;
    }
  }finally{reader.releaseLock();}
  if(expected!==undefined&&count!==expected)throw Error("wrong body length");
  if(result)return result;
  const all=new Uint8Array(count);let at=0;
  for(const chunk of chunks){all.set(chunk,at);at+=chunk.byteLength;}
  return all;
}
async function digest(data:Uint8Array):Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",data as Uint8Array<ArrayBuffer>)),n=>n.toString(16).padStart(2,"0")).join("");
}
function stream(data:Uint8Array):ReadableStream<Uint8Array>{
  let offset=0;return new ReadableStream({pull(controller){
    if(offset===data.length){controller.close();return;}
    const end=Math.min(offset+65536,data.length);controller.enqueue(data.subarray(offset,end));offset=end;
  }});
}
function options(signal:AbortSignal,ttl:number):RequestInit {
  return {signal,redirect:"manual",cf:{cacheEverything:ttl>0,cacheTtlByStatus:{"200-299":ttl,"400-599":0}}} as RequestInit;
}
async function verified(url:string,signal:AbortSignal,v:Version):Promise<Uint8Array>{
  // Do not put unverified upstream bytes into the immutable zone cache.
  const body=await readBody(await fetch(url,options(signal,0)),MAX_BYTES,v.bytes);
  if(await digest(body)!==v.sha256)throw Error("integrity failure");
  return body;
}
function headers(v:Version,checked:string,mode:string,timing:string):Headers{
  return new Headers({"Content-Type":"application/json; charset=utf-8","Cache-Control":"public, max-age=60, must-revalidate",
    "X-Content-Type-Options":"nosniff","X-Rail-Snapshot-Status":"verified-current","X-Rail-Snapshot-Sha256":v.sha256,
    "X-Rail-Snapshot-Checked-At":checked,"X-Rail-Cache":mode,"ETag":'"'+v.sha256+'"',"Server-Timing":timing});
}
// GET If-None-Match uses weak comparison. Cloudflare may weaken a strong
// origin ETag when compressing the identical representation.
function matchesETag(header:string|null,etag:string):boolean{
  if(!header)return false;
  const value=header.trim();
  if(value==="*")return true;
  if(!/^(?:W\/)?"[\x21\x23-\x7e\x80-\xff]*"(?:[ \t]*,[ \t]*(?:W\/)?"[\x21\x23-\x7e\x80-\xff]*")*$/.test(value))return false;
  return (value.match(/(?:W\/)?"[\x21\x23-\x7e\x80-\xff]*"/g)||[]).some(tag=>tag.replace(/^W\//,"")===etag);
}
export async function onRequestGet(context:Context){
  const signal=AbortSignal.timeout(28000),started=performance.now();
  try{
    const index=await fetch(MANIFEST,options(signal,MANIFEST_TTL));
    if(index.status===404){
      // Transitional rollout only; never substitute an old data version for a bad manifest.
      const body=await readBody(await fetch(SNAPSHOT,options(signal,120)),MAX_BYTES);
      return new Response(stream(body),{headers:{"Content-Type":"application/json; charset=utf-8",
        "Cache-Control":"public, max-age=60","X-Content-Type-Options":"nosniff","X-Rail-Snapshot-Status":"legacy-unversioned"}});
    }
    const m=parseManifest(JSON.parse(new TextDecoder().decode(await readBody(index,4096))));
    const timing="manifest;dur="+(performance.now()-started).toFixed(1),v=m.current,etag='"'+v.sha256+'"';
    if(matchesETag(context.request.headers.get("if-none-match"),etag))
      return new Response(null,{status:304,headers:headers(v,m.checkedAt,"NOT-MODIFIED",timing)});
    const cache=(globalThis as unknown as {caches?:{default?:Cache}}).caches?.default;
    const key=new Request(new URL("/api/.rail-national-immutable/"+v.sha256,context.request.url).href);
    const hit=cache?await cache.match(key).catch(()=>undefined):undefined;
    if(hit?.ok&&hit.body&&hit.headers.get("X-Rail-Snapshot-Sha256")===v.sha256&&hit.headers.get("X-Rail-Snapshot-Bytes")===String(v.bytes))
      return new Response(hit.body,{headers:headers(v,m.checkedAt,"HIT",timing)});
    let body:Uint8Array,mode="MISS";const t=performance.now();
    try{body=await verified(ROOT+v.commit+"/schedule.json",signal,v);}
    catch{body=await verified(SNAPSHOT,signal,v);mode="MISS-MUTABLE-VERIFIED";}
    // Fully hash/size-validate before success or cache admission; two streams
    // refer to the same bounded buffer, avoiding large Response(buffer) copies.
    const response=new Response(stream(body),{headers:headers(v,m.checkedAt,mode,timing+", snapshot;dur="+(performance.now()-t).toFixed(1))});
    if(cache){
      const immutable=new Response(stream(body),{headers:{"Content-Type":"application/json; charset=utf-8",
        "Cache-Control":"public, max-age="+IMMUTABLE_TTL+", immutable","X-Rail-Snapshot-Sha256":v.sha256,"X-Rail-Snapshot-Bytes":String(v.bytes)}});
      context.waitUntil(cache.put(key,immutable).catch(()=>{}));
    }
    return response;
  }catch{
    return Response.json({error:"全国时刻表暂不可用，请稍后重试。"},{status:503,headers:{"Cache-Control":"no-store"}});
  }
}
