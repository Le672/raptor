import {APPS} from '../pwa/sites.mjs';
export const VISIT_SITES = [
  ...APPS.map(app=>({site:app.host,name:app.short})),
  {site:'user.yukino.bond',name:'个人中心'},
  {site:'videodl.yukino.bond',name:'视频链接解析'},
];
export function visitSite(origin) {
  try {
    const url=new URL(origin);
    if(url.protocol!=='https:'||url.origin!==origin||url.port)return null;
    const site=url.hostname==='yukino.bond'?'www.yukino.bond':url.hostname;
    return VISIT_SITES.some(item=>item.site===site)?site:null;
  }catch{return null;}
}

// Fixed verbs only. No resource identifiers, media titles or URLs are accepted.
export const FEATURE_EVENTS = Object.freeze({
  videodl: ['resolve-request','resolve-ready','resolve-unavailable','official-preview'],
  cinema: ['search','play-start'], comic: ['search','play-start'],
  ln: ['search','chapter-open'], novel: ['search','chapter-open'],
  pixiv: ['search'], jm: ['search'],
});
export function allowedFeatureEvent(site, action) {
  if(typeof action!=='string'||action.length>32||typeof site!=='string')return false;
  const key=site.split('.')[0];
  return Object.prototype.hasOwnProperty.call(FEATURE_EVENTS,key)&&FEATURE_EVENTS[key].includes(action);
}
