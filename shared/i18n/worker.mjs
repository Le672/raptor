import {appearanceAt} from '../theme/appearance.mjs';
import {splitLocalePath,localePath,isPagePath,languageCookie,localizedHref} from './routes.mjs';

// A small same-origin identity view for the common header. No credentials,
// email, database records or mutations are exposed by this endpoint.
export async function shellAccount(request,get=fetch) {
  if(new URL(request.url).pathname!=='/api/yukino-shell/account')return null;
  const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store',Vary:'Cookie','X-Content-Type-Options':'nosniff'};
  if(request.method!=='GET')return Response.json({error:'Method not allowed'},{status:405,headers});
  const cookie=(request.headers.get('Cookie')||'').split(';').map(v=>v.trim()).filter(v=>v.startsWith('__Secure-yukino_session='));
  if(cookie.length!==1)return Response.json({user:null},{headers});
  try{
    // Use manual so older Worker compatibility dates can construct the request.
    // Non-OK redirects are rejected below; the session never follows Location.
    const response=await get(new Request('https://www.yukino.bond/api/auth/me',{headers:{Cookie:cookie[0],Accept:'application/json'},redirect:'manual',signal:AbortSignal.timeout(6000)}));
    if(response.status===401)return Response.json({user:null},{headers});
    if(!response.ok)throw Error('Identity unavailable');
    const value=await response.json(),user=value?.user;
    if(!user||typeof user.name!=='string'||!['admin','user'].includes(user.role))throw Error('Invalid identity');
    return Response.json({user:{name:user.name.slice(0,100),role:user.role}},{headers});
  }catch{return Response.json({user:null,unavailable:true},{headers});}
}
export function shellTheme(request,date=new Date()) {
  if(new URL(request.url).pathname!=='/api/yukino-shell/theme')return null;
  const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
  if(request.method!=='GET')return Response.json({error:'Method not allowed'},{status:405,headers:{...headers,Allow:'GET'}});
  const zone=request.cf?.timezone;
  return Response.json({theme:typeof zone==='string'&&zone?appearanceAt(zone,date):null},{headers});
}
export function localeRequest(request) {
  const url=new URL(request.url),locale=splitLocalePath(url.pathname);
  if(locale.language){
    if(!isPagePath(locale.pathname))return {response:new Response('Not found',{status:404})};
    if(url.pathname===locale.base)return {response:new Response(null,{status:308,headers:{Location:locale.base+'/'+url.search}})};
    url.pathname=locale.pathname;return {request:new Request(url,request),language:locale.language};
  }
  const preference=languageCookie(request.headers.get('Cookie')||'');
  if(['GET','HEAD'].includes(request.method)&&preference!=='original'&&isPagePath(url.pathname)){
    url.pathname=localePath(url.pathname,preference);
    return {response:new Response(null,{status:302,headers:{Location:url.href,'Cache-Control':'private, no-store',Vary:'Cookie'}})};
  }
  return {request,language:null};
}
export function localeResponse(response,originalRequest,language) {
  if(!language)return response;
  const location=response.headers.get('Location');
  if(location){const headers=new Headers(response.headers);headers.set('Location',localizedHref(location,language,originalRequest.url));return new Response(response.body,{status:response.status,statusText:response.statusText,headers});}
  if(!response.headers.get('Content-Type')?.includes('text/html')||typeof HTMLRewriter==='undefined')return response;
  let rewrite=new HTMLRewriter().on('html',{element(el){el.setAttribute('lang',language==='zh'?'zh-CN':language);}});
  const result=rewrite.transform(response),headers=new Headers(result.headers);headers.delete('Content-Length');headers.delete('ETag');
  headers.set('Content-Language',language==='zh'?'zh-CN':language);
  return new Response(result.body,{status:result.status,statusText:result.statusText,headers});
}
export function localizedWorker(worker) {
  return {...worker,async fetch(request,env,ctx){
    const appearance=shellTheme(request);if(appearance)return appearance;
    const identity=await shellAccount(request);if(identity)return identity;
    const route=localeRequest(request);if(route.response)return route.response;
    return localeResponse(await worker.fetch.call(worker,route.request,env,ctx),request,route.language);
  }};
}
