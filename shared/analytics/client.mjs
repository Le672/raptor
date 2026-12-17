import {allowedFeatureEvent,visitSite} from './sites.mjs';
const endpoint=typeof location!=='undefined'&&['tools.yukino.bond','draw.yukino.bond'].includes(location.hostname)?'/api/domain-visits':'https://www.yukino.bond/api/domain-visits';
let previous='',pending=null;
const canMeasure=()=>typeof window!=='undefined'&&visitSite(location.origin)&&navigator.doNotTrack!=='1'&&navigator.globalPrivacyControl!==true;
const post=(body)=>fetch(endpoint,{method:'POST',credentials:'omit',referrerPolicy:'no-referrer',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(6500)});
export function recordFeature(action){
  if(!canMeasure()||!allowedFeatureEvent(visitSite(location.origin),action))return;
  void post({id:crypto.randomUUID(),action}).catch(()=>{});
}
export function recordPageVisit(){
  if(!canMeasure())return;
  if(/^\/(?:api|admin|login|register|migration)(?:\/|$)/.test(location.pathname)){previous='';return;}
  const page=location.origin+location.pathname;
  if(page===previous)return;
  previous=page;
  const event={id:crypto.randomUUID(),attempts:0};pending=event;
  async function send(){
    if(event.attempts++>=2)return;
    try{
      const result=await post({id:event.id});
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
  window.addEventListener('yukino-feature',event=>recordFeature(event.detail));
}
