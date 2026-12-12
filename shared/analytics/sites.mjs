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
