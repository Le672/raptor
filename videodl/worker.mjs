import {localizedWorker} from '../shared/i18n/worker.mjs';
import {publicHumanConfig} from '../shared/turnstile/server.mjs';
import {bridge} from './bridge.mjs';
import {archiveLinks,slug} from './public/resolve.mjs';

const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const json=(body,status=200)=>Response.json(body,{status,headers});
async function readLimited(response){
  const reader=response.body?.getReader();
  if(!reader)throw Error();
  let count=0, text='';
  const decoder=new TextDecoder();
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      count+=value.byteLength;
      if(count>1_500_000)throw Error();
      text+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(text+decoder.decode());
  }finally{await reader.cancel().catch(()=>{});}
}
const siteWorker = {async fetch(req,env){
  const url=new URL(req.url);
  if(url.pathname==='/api/human-check'&&req.method==='GET')return json(publicHumanConfig(env,'video_resolve'));
  const routed=await bridge(req,env);if(routed)return routed;
  if(req.method!=='GET'&&req.method!=='HEAD')return json({error:'仅支持读取'},405);
  if(url.pathname==='/api/health')return json({ok:true,service:'VideoDL',relay:false});
  if(url.pathname==='/api/archive'){
    const id=url.searchParams.get('id')??'';
    if(!slug.test(id))return json({error:'无效条目'},400);
    if(req.method==='HEAD')return new Response(null,{headers});
    try{
      const get=env.FETCH??fetch;
      // Older Workers compatibility dates require manual mode. Non-2xx never leaves this origin.
      const response=await get('https://archive.org/metadata/'+encodeURIComponent(id),{headers:{Accept:'application/json'},redirect:'manual',signal:AbortSignal.timeout(6000)});
      if(!response.ok)throw Error();
      return json({files:archiveLinks(id,await readLimited(response))});
    }catch{return json({error:'暂时无法读取原站资料'},502);}
  }
  if(url.pathname.startsWith('/api/'))return json({error:'未知接口'},404);
  return env.ASSETS.fetch(req);
}};

export default localizedWorker(siteWorker);
