import {visitSite} from '../../shared/analytics/sites.mjs';
const upstream='https://tools.yukino.bond/lab/api/translate';
function headers(origin:string){return {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Vary':'Origin',
  'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type'};}
export async function onRequest({request}:{request:Request}){
  const origin=request.headers.get('Origin')||new URL(request.url).origin;
  if(!visitSite(origin))return new Response(null,{status:403,headers:headers('null')});
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:headers(origin)});
  if(request.method!=='POST')return new Response(null,{status:405,headers:headers(origin)});
  if(!request.headers.get('Content-Type')?.startsWith('application/json'))return new Response(null,{status:415,headers:headers(origin)});
  const reader=request.body?.getReader();let size=0;const chunks:Uint8Array[]=[];
  try{
    if(reader)for(;;){const next=await reader.read();if(next.done)break;size+=next.value.length;if(size>18000)return new Response(null,{status:413,headers:headers(origin)});chunks.push(next.value);}
  }catch{return new Response(null,{status:400,headers:headers(origin)});}finally{await reader?.cancel().catch(()=>{});}
  const data=new Uint8Array(size);let at=0;for(const chunk of chunks){data.set(chunk,at);at+=chunk.length;}
  try{
    const response=await fetch(upstream,{method:'POST',redirect:'manual',headers:{'Content-Type':'application/json','Origin':origin},body:data,signal:AbortSignal.timeout(40000)});
    if(response.status>=300&&response.status<400||!response.headers.get('Content-Type')?.includes('application/json')){await response.body?.cancel();throw Error();}
    return new Response(response.body,{status:response.status,headers:headers(origin)});
  }catch{return Response.json({error:'翻译服务暂不可用，请稍后重试。'},{status:503,headers:headers(origin)});}
}
