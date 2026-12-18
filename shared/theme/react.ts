import {useSyncExternalStore} from 'react';
import {setSiteAppearance} from './browser.mjs';
type Theme='light'|'dark';
const subscribe=(notify:()=>void)=>{
  window.addEventListener('yukino-theme-change',notify);
  return ()=>window.removeEventListener('yukino-theme-change',notify);
};
export function useSiteAppearance(fallback:Theme){
  const get=():Theme=>{
    const active=document.documentElement.dataset.yukinoTheme;
    return active==='light'||active==='dark'?active:fallback;
  };
  return [useSyncExternalStore(subscribe,get,()=>fallback),setSiteAppearance] as const;
}
