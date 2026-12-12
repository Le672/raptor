import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bridge,engineRequest,verifyPublicLinks,QueueCore,hash} from '../bridge.mjs';

test('canonicalizes permitted platform pages but never arbitrary destinations or private Vimeo hashes',()=>{
 assert.deepEqual(engineRequest('https://youtu.be/YE7VzlLtp-4?si=foo'),{platform:'YouTube',url:'https://www.youtube.com/watch?v=YE7VzlLtp-4'});
 assert.equal(engineRequest('https://vimeo.com/1084537?h=private'),null);
 assert.throws(()=>engineRequest('https://youtu.be.evil.invalid/YE7VzlLtp-4'));
 assert.equal(engineRequest('https://www.douyin.com/user/anything'),null);
 assert.equal(engineRequest('https://www.douyin.com/video/7689256648480705834').platform,'抖音');
});

test('accepts only an independently reachable video, drops non-approved redirects and never reads media bytes',async()=>{
 const formats=[{url:'https://v16-webapp-prime.tiktok.com/video/good',height:720,ext:'mp4'},{url:'https://v16-webapp-prime.tiktok.com/video/redirect'},{url:'https://127.0.0.1/intruder.mp4'}];
 const calls=[];
 const links=await verifyPublicLinks('TikTok',formats,async(url,options)=>{
   calls.push(url);assert.equal(options.method,'HEAD');assert.equal(options.redirect,'manual');
   if(url.endsWith('redirect'))return new Response(null,{status:302,headers:{Location:'https://127.0.0.1/'}});
   return new Response(null,{headers:{'Content-Type':'video/mp4'}});
 });
 assert.equal(calls.length,2);
 assert.deepEqual(links,[{url:formats[0].url,height:720,ext:'mp4'}]);
});

test('public submits and reads work, but only the authenticated outbound agent can claim or update',async()=>{
 let state;
 const t={get:async()=>state,put:async(k,v)=>{state=v;}};
 const core=new QueueCore({transaction:fn=>fn(t)});
 const token='long-agent-token-'.repeat(3);
 const env={AGENT_HASH:await hash(token),VIDEO_QUEUE:{getByName:()=>({fetch:(u,o)=>core.fetch(new Request(u,o))})},
   MEDIA_PROBE:async()=>new Response(null,{headers:{'Content-Type':'video/mp4'}})};
 const api=(path,opt)=>bridge(new Request('https://videodl.yukino.bond'+path,opt),env);
 const submit=()=>api('/api/resolve',{method:'POST',body:JSON.stringify({url:'https://www.tiktok.com/@scout2015/video/6718335390845095173'})});
 assert.equal((await submit()).status,503,'an unconnected agent must not add a stranded job');
 assert.equal((await api('/api/agent/take')).status,401);
 assert.equal((await submit()).status,503,'unauthenticated requests cannot make the resolver look online');
 const headers={Authorization:'Bearer '+token};
 assert.equal((await api('/api/agent/take',{headers})).status,204);
 const submitted=await submit();
 assert.equal(submitted.status,202);
 const {id}=await submitted.json();
 assert.equal((await (await api('/api/agent/take',{headers})).json()).id,id);
 assert.equal((await (await api('/api/job?id='+id)).json()).state,'running');
 await api('/api/agent/result?id='+id,{method:'POST',headers,body:JSON.stringify({platform:'TikTok',formats:[{url:'https://v16-webapp-prime.tiktok.com/one',ext:'mp4'}]})});
 assert.equal((await (await api('/api/job?id='+id)).json()).state,'ready');
});


test('stale resolver heartbeat returns a clear terminal state and frees queued slots',async t=>{
 let now=1000, stored;
 t.mock.method(Date,'now',()=>now);
 const db={get:async()=>structuredClone(stored),put:async(k,v)=>{stored=structuredClone(v)}};
 const core=new QueueCore({transaction:fn=>fn(db)});
 const api=(path,data)=>core.fetch(new Request('https://queue.internal'+path,data?{method:'POST',body:JSON.stringify(data)}:{}));
 assert.equal((await api('/take')).status,204);
 const source={platform:'TikTok',url:'https://www.tiktok.com/@scout2015/video/6718335390845095173'};
 const {id}=await (await api('/submit',{source,key:'1'})).json();
 now+=74000;
 const response=await (await api('/job?id='+id)).json();
 assert.equal(response.state,'unavailable');
 assert.equal(response.reason,'resolver_offline');
 assert.equal((await api('/submit',{source,key:'2'})).status,503);
 assert.equal((await api('/take')).status,204);
 assert.equal((await api('/submit',{source,key:'2'})).status,202);
});

test('public resolver health reads only the authenticated agent heartbeat and never writes a job',async t=>{
 let now=1000, state, writes=0;
 t.mock.method(Date,'now',()=>now);
 const db={get:async()=>structuredClone(state),put:async(k,v)=>{state=structuredClone(v);writes++;}};
 const core=new QueueCore({...db,transaction:fn=>fn(db)});
 const token='long-agent-token-'.repeat(3);
 const env={AGENT_HASH:await hash(token),VIDEO_QUEUE:{getByName:()=>({fetch:(u,o)=>core.fetch(new Request(u,o))})}};
 const call=(path,headers)=>bridge(new Request('https://videodl.yukino.bond'+path,{headers}),env);
 const health=()=>call('/api/resolver-health');
 let res=await health();
 assert.equal(res?.status,503);
 assert.deepEqual(await res.json(),{online:false});
 assert.equal(writes,0);
 assert.equal((await call('/api/agent/take')).status,401);
 assert.equal((await call('/api/agent/take',{Authorization:'Bearer '+token})).status,204);
 res=await health();
 assert.equal(res.status,200);
 assert.deepEqual(await res.json(),{online:true});
 now+=73000;
 assert.equal((await health()).status,503);
 assert.equal(writes,1);
 assert.deepEqual(state.jobs,[]);
});

test('rate limits distinguish visitor cooldown, full queue and exhausted daily quota', async()=>{
 const now=Date.now();
 const make=(extra={})=>({jobs:[],recent:{},day:new Date().toISOString().slice(0,10),count:0,lastAgentAt:now,...extra});
 const submit=async(state)=>{
   const q=new QueueCore({transaction:fn=>fn({get:async()=>state,put:async()=>{}})});
   const response=await q.fetch(new Request('https://queue.internal/submit',{
     method:'POST',body:JSON.stringify({key:'visitor',source:{url:'https://www.bilibili.com/video/BV1VZ1UzoEct'}}),
   }));
   assert.equal(response.status,429);
   return response.json();
 };
 const cooldown=await submit(make({recent:{visitor:now-1000}}));
 assert.equal(cooldown.reason,'visitor_cooldown');
 assert.ok(cooldown.retryAfter>0&&cooldown.retryAfter<=45);
 assert.equal((await submit(make({jobs:Array.from({length:4},()=>({source:{url:'other'},time:now,state:'pending'}))}))).reason,'queue_busy');
 assert.equal((await submit(make({count:180}))).reason,'daily_limit');
});

test('Bilibili split tracks require two independently reachable source files',async()=>{
 const inputs=[
   {url:'https://x.bilivideo.com/a.m4s',ext:'m4a',kind:'audio'},
   {url:'https://x.bilivideo.com/v.m4s',ext:'mp4',kind:'video',height:720},
 ];
 const mk=(broken=false)=>async(url,options)=>{
   assert.equal(options.method,'HEAD');
   assert.equal(options.headers,undefined);
   const audio=url.endsWith('/a.m4s');
   return new Response(null,{status:broken&&audio?403:200,headers:{'Content-Type':audio?'audio/mp4':'video/mp4'}});
 };
 assert.deepEqual((await verifyPublicLinks('哔哩哔哩',inputs,mk())).map(f=>f.kind).sort(),['audio','video']);
 assert.deepEqual(await verifyPublicLinks('哔哩哔哩',inputs,mk(true)),[]);
 assert.deepEqual(await verifyPublicLinks('哔哩哔哩',[inputs[1]],mk()),[]);
});

test('distinguishes no extractor output from an upstream file that fails anonymous verification',async t=>{
 let state;
 const transaction={get:async()=>structuredClone(state),put:async(_,v)=>{state=structuredClone(v);}};
 const core=new QueueCore({transaction:fn=>fn(transaction)});
 const token='agent-result-diagnostic-'.repeat(3);
 const headers={Authorization:'Bearer '+token};
 const env={AGENT_HASH:await hash(token),VIDEO_QUEUE:{getByName:()=>({fetch:(u,o)=>core.fetch(new Request(u,o))})},
   MEDIA_PROBE:async()=>new Response(null,{status:403,headers:{'content-type':'text/html'}})};
 const api=(path,opt)=>bridge(new Request('https://videodl.yukino.bond'+path,opt),env);
 await api('/api/agent/take',{headers});
 for(const [i,formats,reason,reported] of [
   [0,[],'no_candidate','untrusted text'],
   [2,[],'login_required','login_required'],
   [1,[{url:'https://x.bilivideo.com/test.mp4',ext:'mp4'}],'source_unreachable'],
 ]){
  const submitted=await api('/api/resolve',{method:'POST',headers:{'CF-Connecting-IP':'192.0.2.'+(i+1)},body:JSON.stringify({url:['https://www.bilibili.com/video/BV1VZ1UzoEct','https://www.bilibili.com/video/BV1jaWR6VESY','https://www.youtube.com/watch?v=YE7VzlLtp-4'][i]})});
  assert.equal(submitted.status,202);
  const {id}=await submitted.json();
  await api('/api/agent/take',{headers});
  await api('/api/agent/result?id='+id,{method:'POST',headers,body:JSON.stringify({platform:i===2?'YouTube':'哔哩哔哩',formats,reason:reported})});
  assert.deepEqual(await (await api('/api/job?id='+id)).json(),{state:'unavailable',formats:[],reason});
 }
});

test('checks up to three candidate files concurrently and does not publish duplicates',async()=>{
 const inputs=['a','b','a','ignored'].map(id=>({url:'https://x.bilivideo.com/'+id+'.mp4'}));
 const pending=[];
 const promise=verifyPublicLinks('哔哩哔哩',inputs,(url,opts)=>new Promise(resolve=>{pending.push({url,opts,resolve});}));
 assert.equal(pending.length,2);
 for(const item of pending){assert.equal(item.opts.method,'HEAD');item.resolve(new Response(null,{headers:{'Content-Type':'video/mp4'}}));}
 assert.equal((await promise).length,2);
});

test('an enforced video challenge blocks queue submission but not public status polling', async () => {
  const calls=[];
  const env={
    TURNSTILE_MODE:'required', TURNSTILE_SITE_KEY:'public', TURNSTILE_SECRET_KEY:'private',
    HUMAN_VERIFY_FETCH:async()=>Response.json({success:true,hostname:'videodl.yukino.bond',action:'video_resolve'}),
    VIDEO_QUEUE:{getByName:()=>({fetch:async(url,opts)=>{calls.push({url,opts});return Response.json({ok:true});}})},
  };
  const request=(path,body)=>new Request('https://videodl.yukino.bond'+path,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const url='https://www.bilibili.com/video/BV1VZ1UzoEct';
  assert.equal((await bridge(request('/api/resolve',{url}),env)).status,403);
  assert.deepEqual(calls,[]);
  assert.equal((await bridge(request('/api/resolver-health'),env)).status,200);
  assert.equal((await bridge(request('/api/resolve',{url,humanToken:'test-token'}),env)).status,200);
  assert.doesNotMatch(calls[1].opts.body,/test-token|humanToken/);
});
