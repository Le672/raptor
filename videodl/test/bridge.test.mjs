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
 const submitted=await api('/api/resolve',{method:'POST',body:JSON.stringify({url:'https://www.tiktok.com/@scout2015/video/6718335390845095173'})});
 assert.equal(submitted.status,202);
 const {id}=await submitted.json();
 assert.equal((await api('/api/agent/take')).status,401);
 const headers={Authorization:'Bearer '+token};
 assert.equal((await (await api('/api/agent/take',{headers})).json()).id,id);
 assert.equal((await (await api('/api/job?id='+id)).json()).state,'running');
 await api('/api/agent/result?id='+id,{method:'POST',headers,body:JSON.stringify({platform:'TikTok',formats:[{url:'https://v16-webapp-prime.tiktok.com/one',ext:'mp4'}]})});
 assert.equal((await (await api('/api/job?id='+id)).json()).state,'ready');
});
