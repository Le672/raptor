import { recordVisitor, recordFeature } from "../_utils/admin-analytics";
import {allowedFeatureEvent,visitSite} from '../../shared/analytics/sites.mjs';
import {prepareDomainVisits,type DomainVisitDB} from '../_utils/domain-visits';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function response(origin:string,status:number){
  return new Response(null,{status,headers:{'Cache-Control':'no-store','Access-Control-Allow-Origin':origin,
    'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type','Vary':'Origin'}});
}
export async function onRequest({request,env}:{request:Request;env:{DB?:DomainVisitDB}}){
  const origin=request.headers.get('Origin')??'',site=visitSite(origin);
  if(!site)return response('null',403);
  if(request.method==='OPTIONS')return response(origin,204);
  if(request.method!=='POST')return response(origin,405);
  if(!request.headers.get('Content-Type')?.startsWith('application/json'))return response(origin,415);
  const reader=request.body?.getReader();let text='',size=0;
  try{
    if(reader)for(;;){const item=await reader.read();if(item.done)break;size+=item.value.length;if(size>128)return response(origin,413);text+=new TextDecoder().decode(item.value);}
  }catch{return response(origin,400);}finally{await reader?.cancel().catch(()=>{});}
  let id:unknown, action:unknown;
  try{
    const parsed=JSON.parse(text);id=parsed?.id;action=parsed?.action;
    if(!parsed||Object.keys(parsed).some(key=>key!=='id'&&key!=='action'))return response(origin,400);
  }catch{return response(origin,400);}
  if(typeof id!=='string'||!uuid.test(id))return response(origin,400);
  if(action!==undefined&&(typeof action!=='string'||!allowedFeatureEvent(site,action)))return response(origin,400);
  if(!env.DB)return response(origin,503);
  try{
    if(typeof action==='string'){await recordFeature(env.DB,site,id,action);return response(origin,204);}
    await prepareDomainVisits(env.DB);
    const day=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
    const written=await env.DB.prepare('INSERT OR IGNORE INTO domain_visit_events(id,site,day) VALUES(?,?,?)').bind(id,site,day).run();
    if(written.meta?.changes===1)await recordVisitor(env.DB,site,request).catch(()=>{});
    return response(origin,204);
  }catch{return response(origin,503);}
}
