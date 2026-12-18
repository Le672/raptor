import {mountThemeControl,startTheme} from './browser.mjs';
startTheme();
const mount=()=>{
  const target=document.querySelector('[data-site-appearance-host]');
  if(target)mountThemeControl(target);
};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});
else mount();
