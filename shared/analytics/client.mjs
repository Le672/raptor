import {visitSite} from './sites.mjs';
const endpoint=typeof location!=='undefined'&&['tools.yukino.bond','draw.yukino.bond'].includes(location.hostname)?'/api/domain-visits':'https://www.yukino.bond/api/domain-visits';
let previous='',pending=null;
export function recordPageVisit(){
  if(typeof window==='undefined'||!visitSite(location.origin)||navigator.doNotTrack==='1')return;
  if(/^\/(?:api|admin|login|register|migration)(?:\/|$)/.test(location.pathname)){previous='';return;}
  const page=location.origin+location.pathname;
  if(page===previous)return;
  previous=page;
  const event={id:crypto.randomUUID(),attempts:0};pending=event;
  async function send(){
    if(event.attempts++>=2)return;
    try{
      const result=await fetch(endpoint,{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:event.id}),signal:AbortSignal.timeout(6500)});
      if(result.status!==204)throw Error();
      if(pending===event)pending=null;
    }catch{if(pending===event&&event.attempts<2)setTimeout(()=>void send(),10000);}
  }
  void send();
}
if(typeof document!=='undefined'){
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',recordPageVisit,{once:true});else recordPageVisit();
  window.addEventListener('popstate',recordPageVisit);
  window.addEventListener('yukino-page-visit',recordPageVisit);
}
