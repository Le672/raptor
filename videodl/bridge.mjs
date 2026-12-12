import {checkHuman} from '../shared/turnstile/server.mjs';
import {parseVideo} from './public/resolve.mjs';

const source = {
  '哔哩哔哩':['bilivideo.com','bilivideo.cn'],
  'YouTube':['googlevideo.com'],
  'TikTok':['tiktok.com','tiktokcdn.com','tiktokv.com'],
  '抖音':['douyinvod.com','douyinpic.com','douyinvod.com.cn'],
  'Vimeo':['akamaized.net','vimeocdn.com','vimeo.com'],
  'Dailymotion':['dmcdn.net'],
};
const handlers = [
  ['哔哩哔哩','bilibili.com',/^\/video\/(?:BV[\w]{10}|av\d{1,18})\/?$/i],
  ['YouTube','youtube.com',/^\/(?:watch|shorts\/[\w-]{11}|live\/[\w-]{11})\/?$/],
  ['TikTok','tiktok.com',/^\/@[\w.]+\/video\/\d{8,24}\/?$/],
  ['抖音','douyin.com',/^\/video\/\d{10,24}\/?$/],
  ['Vimeo','vimeo.com',/^\/\d{1,15}\/?$/],
  ['Dailymotion','dailymotion.com',/^\/video\/[A-Za-z0-9]+\/?$/],
];
const onDomain=(hostname,domain)=>hostname===domain||hostname.endsWith('.'+domain);

export function engineRequest(input){
  const parsed=parseVideo(input), url=new URL(parsed.original);
  if(parsed.platform==='YouTube'&&url.hostname==='youtu.be'&&parsed.embed)return {platform:parsed.platform,url:'https://www.youtube.com/watch?v='+url.pathname.slice(1)};
  if(parsed.platform==='Dailymotion'&&url.hostname==='dai.ly'&&parsed.embed)return {platform:parsed.platform,url:'https://www.dailymotion.com/video/'+url.pathname.slice(1)};
  if(parsed.platform==='Vimeo'&&url.hostname==='player.vimeo.com'&&parsed.embed)return {platform:parsed.platform,url:'https://vimeo.com/'+url.pathname.split('/')[2]};
  if(!handlers.some(([title,domain,path])=>parsed.platform===title&&onDomain(url.hostname,domain)&&path.test(url.pathname)))return null;
  const keep=parsed.platform==='YouTube'?['v']:parsed.platform==='哔哩哔哩'?['p']:[];
  for(const key of [...url.searchParams.keys()])if(!keep.includes(key))url.searchParams.delete(key);
  if(parsed.platform==='YouTube'&&!parsed.embed)return null;
  if(parsed.platform==='Vimeo'&&!parsed.embed)return null;
  url.hash='';
  return {platform:parsed.platform,url:url.href};
}
export function mediaURL(platform,input){
  try{
    const u=new URL(input);
    return typeof input==='string'&&input.length<=6000&&u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&
      !/\.(?:m3u8|mpd)(?:$|\/)/i.test(u.pathname)&&source[platform]?.some(domain=>onDomain(u.hostname,domain))?u:null;
  }catch{return null;}
}
export async function verifyPublicLinks(platform,formats,probe=fetch){
  if(!Array.isArray(formats))return [];
  const seen=new Set(), candidates=[];
  for(const f of formats.slice(0,3)){
    const kind=f?.kind??'complete';
    if(!['complete','video','audio'].includes(kind)||(kind!=='complete'&&platform!=='哔哩哔哩'))continue;
    if(kind==='audio'&&!['m4a','webm'].includes(f?.ext))continue;
    if(kind==='video'&&!['mp4','webm'].includes(f?.ext))continue;
    let u=mediaURL(platform,f?.url);
    if(!u||seen.has(u.href))continue;
    seen.add(u.href);
    candidates.push({f,kind,u});
  }
  const found=await Promise.all(candidates.map(async ({f,kind,u})=>{
    try{
      const signal=AbortSignal.timeout(3000);
      let response;
      for(let hop=0;hop<3;hop++){
        response=await probe(u.href,{method:'HEAD',redirect:'manual',signal});
        if(response.status<300||response.status>=400)break;
        const next=response.headers.get('Location');
        if(!next)break;
        u=mediaURL(platform,new URL(next,u).href);
        if(!u)break;
      }
      const mime=(response?.headers.get('Content-Type')??'').split(';',1)[0].trim().toLowerCase();
      const expectedMime=kind==='audio'
        ? (f.ext==='webm'?['audio/webm']:['audio/mp4','audio/x-m4a'])
        : (kind==='video'?[f.ext==='webm'?'video/webm':'video/mp4']:['video/mp4','video/webm']);
      if(!u||!response?.ok||!expectedMime.includes(mime))return null;
      const height=kind!=='audio'&&Number.isSafeInteger(f.height)&&f.height>0&&f.height<=10000?f.height:null;
      const ext=kind==='audio'?f.ext:mime==='video/webm'?'webm':'mp4';
      return {url:u.href,height,ext,...(kind==='complete'?{}:{kind})};
    }catch{return null;/* Never relay or retry with browser credentials. */}
  }));
  const used=new Set();
  const links=found.filter(file=>{if(!file||used.has(file.url))return false;used.add(file.url);return true;});
  const complete=links.filter(f=>!f.kind);
  if(complete.length)return complete;
  const video=links.find(f=>f.kind==='video'), audio=links.find(f=>f.kind==='audio');
  return video&&audio?[video,audio]:[];
}

const agentReason=value=>['login_required','source_refused','restricted','resolver_timeout'].includes(value)?value:'no_candidate';
const noStore={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const json=(data,status=200)=>Response.json(data,{status,headers:noStore});
const jobId=/^[0-9a-f-]{36}$/;
const agentHeartbeatWindow=72000, agentHeartbeatWrite=24000;
const resolverOffline='直链解析服务暂未连接。仍可打开原站或加载官方预览。';

export class QueueCore {
 constructor(storage){this.storage=storage;}
 async fetch(req){
   const u=new URL(req.url), now=Date.now();
   if(u.pathname==='/health'&&req.method==='GET'){
     const state=await this.storage.get('state');
     const age=now-(state?.lastAgentAt??NaN);
     const online=age>=0&&age<agentHeartbeatWindow;
     return json({online},online?200:503);
   }
   const payload=req.method==='POST'?await req.json().catch(()=>null):null;
   return this.storage.transaction(async txn=>{
     const state=await txn.get('state')??{jobs:[],recent:{},day:'',count:0};
     const previousLength=state.jobs.length;
     const jobs=state.jobs=state.jobs.filter(j=>now-j.time<180000);
     state.recent=Object.fromEntries(Object.entries(state.recent).filter(([,at])=>now-at<45000));
     const day=new Date(now).toISOString().slice(0,10);
     if(state.day!==day){state.day=day;state.count=0;}
     const online=Number.isFinite(state.lastAgentAt)&&now-state.lastAgentAt<agentHeartbeatWindow;
     const wasClaim= u.pathname==='/take';
     let changed=previousLength!==jobs.length;
     if(wasClaim&&(!online||now-state.lastAgentAt>=agentHeartbeatWrite)){
       state.lastAgentAt=now;
       changed=true;
     }
     for(const j of jobs){
       if(j.state==='pending'&&!online&&!wasClaim){
         j.state='unavailable';j.reason='resolver_offline';changed=true;
       }else if(j.state==='running'&&now-j.started>42000){
         j.state='unavailable';j.reason='resolver_timeout';changed=true;
       }
     }
     const save=()=>txn.put('state',state);
     if(u.pathname==='/submit'){
       if(!payload?.source||!payload?.key)return json({error:'无效请求'},400);
       const duplicate=jobs.find(j=>j.source.url===payload.source.url&&j.state!=='unavailable');
       if(duplicate)return json({id:duplicate.id},202);
       if(!online){if(changed)await save();return json({error:resolverOffline,reason:'resolver_offline'},503);}
       const last=state.recent[payload.key];
       if(Number.isFinite(last)){
         const retryAfter=Math.max(1,Math.ceil((45000-(now-last))/1000));
         return json({reason:'visitor_cooldown',retryAfter,error:'两次直链查询间隔太短。'},429);
       }
       if(state.count>=180)return json({reason:'daily_limit',error:'今天的直链查询额度已用完，仍可加载官方预览。'},429);
       if(jobs.filter(j=>j.state==='running'||j.state==='pending').length>=4)return json({reason:'queue_busy',error:'直链队列已满，稍后可重试。'},429);
       const id=crypto.randomUUID();jobs.push({id,time:now,state:'pending',source:payload.source});
       state.recent[payload.key]=now;state.count++;
       await save();return json({id},202);
     }
     if(wasClaim){
       const job=jobs.find(j=>j.state==='pending');
       if(!job){if(changed)await save();return new Response(null,{status:204,headers:noStore});}
       job.state='running';job.started=now;await save();return json({id:job.id,...job.source});
     }
     const id=u.searchParams.get('id')??'';
     const job=jobId.test(id)?jobs.find(j=>j.id===id):null;
     if(!job)return json({error:'解析请求已过期'},404);
     if(u.pathname==='/job'){
       if(changed)await save();
       return json({state:job.state,formats:job.formats??[],...(job.reason?{reason:job.reason}:{})});
     }
     if(u.pathname==='/result'&&job.state==='running'){
       job.formats=Array.isArray(payload?.formats)?payload.formats:[];
       job.state=job.formats.length?'ready':'unavailable';
       if(!job.formats.length)job.reason=payload?.reason==='source_unreachable'?'source_unreachable':agentReason(payload?.reason);
       await save();return json({ok:true});
     }
     return json({error:'无效步骤'},409);
   });
 }
}
export async function hash(value){
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
 return [...new Uint8Array(bytes)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
async function auth(req,env){
 const token=req.headers.get('Authorization')?.match(/^Bearer ([\w-]{40,100})$/)?.[1];
 if(!token||!/^[a-f0-9]{64}$/.test(env.AGENT_HASH??''))return false;
 const computed=await hash(token);
 let wrong=0;
 for(let i=0;i<64;i++)wrong|=computed.charCodeAt(i)^env.AGENT_HASH.charCodeAt(i);
 return wrong===0;
}
async function limitedJson(req){
 const reader=req.body?.getReader();if(!reader)return null;
 let size=0;const decoder=new TextDecoder();let text='';
 try{
   while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>26000)return null;text+=decoder.decode(value,{stream:true});}
   return JSON.parse(text+decoder.decode());
 }catch{return null;}finally{await reader.cancel().catch(()=>{});}
}
export async function bridge(req,env){
 const u=new URL(req.url);
 const steps={'/api/resolver-health':'/health','/api/resolve':'/submit','/api/job':'/job','/api/agent/take':'/take','/api/agent/result':'/result'};
 if(!Object.hasOwn(steps,u.pathname))return null;
 const method=u.pathname==='/api/job'||u.pathname==='/api/resolver-health'||u.pathname.endsWith('/take')?'GET':'POST';
 if(req.method!==method)return json({error:'请求方法不支持'},405);
 if(u.pathname.startsWith('/api/agent/')&&!(await auth(req,env)))return json({error:'Unauthorized'},401);
 if(u.pathname==='/api/resolve'&&req.headers.has('Origin')&&req.headers.get('Origin')!==u.origin)return json({error:'来源不受支持'},403);
 if(!env.VIDEO_QUEUE)return u.pathname==='/api/resolver-health'?json({online:false},503):json({error:'解析服务暂不可用'},503);
 const stub=env.VIDEO_QUEUE.getByName('jobs-v1');
 const forward=(path,data)=>stub.fetch('https://queue.internal'+path,{method:data?'POST':'GET',...(data?{body:JSON.stringify(data)}:{})});
 if(u.pathname==='/api/resolver-health')return forward('/health');
 if(u.pathname==='/api/resolve'){
   const p=await limitedJson(req);
   let parsed;try{parsed=engineRequest(p?.url);}catch{}
   if(!parsed)return json({error:'这条链接目前只支持原站打开或官方预览。'},422);
   const denied=await checkHuman(env,{action:'video_resolve',hostname:h=>h==='videodl.yukino.bond',token:p?.humanToken},env.HUMAN_VERIFY_FETCH??fetch);
   if(denied)return json({error:denied.error},denied.status);
   const key=await hash((req.headers.get('CF-Connecting-IP')??'local')+new Date().toISOString().slice(0,10));
   return forward('/submit',{source:parsed,key});
 }
 if(u.pathname==='/api/agent/take')return forward('/take');
 const id=u.searchParams.get('id')??'';
 if(!jobId.test(id))return json({error:'无效解析请求'},400);
 if(u.pathname==='/api/job')return forward('/job?id='+id);
 const p=await limitedJson(req);
 if(!p||!Object.hasOwn(source,p.platform))return json({error:'Invalid result'},400);
 const formats=await verifyPublicLinks(p.platform,p.formats,env.MEDIA_PROBE??fetch);
 const reason=formats.length?undefined:Array.isArray(p.formats)&&p.formats.length?'source_unreachable':agentReason(p.reason);
 return forward('/result?id='+id,{formats,reason});
}
