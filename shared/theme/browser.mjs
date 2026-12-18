import {appearanceAt,readAppearance,resolvedAppearance} from './appearance.mjs';

export function setSiteAppearance(preference){
  if(!['auto','light','dark'].includes(preference))return;
  const shared=/(^|\.)yukino\.bond$/i.test(location.hostname);
  document.cookie='yukino_theme='+preference+'; Path=/; Max-Age=31536000; SameSite=Lax'+(shared?'; Domain=yukino.bond':'')+(location.protocol==='https:'?'; Secure':'');
  if(preference!=='auto')document.documentElement.dataset.yukinoTheme=preference;
  window.dispatchEvent(new Event('yukino-theme-preference'));
  window.dispatchEvent(new Event('yukino-theme-change'));
}

let controller;
function start(){
  const root=document.documentElement;
  let edge, busy=false, lastLookup=0;
  let buttons=new Set();
  const label={
    zh:{title:'页面外观',auto:'自动',light:'浅色',dark:'深色'},
    en:{title:'Appearance',auto:'Auto',light:'Light',dark:'Dark'},
    ja:{title:'外観',auto:'自動',light:'ライト',dark:'ダーク'}
  };
  const words=()=>label[root.lang?.split('-')[0]]||label.zh;
  function render(){
    const preference=readAppearance(document.cookie);
    const local=appearanceAt(Intl.DateTimeFormat().resolvedOptions().timeZone);
    const value=resolvedAppearance(preference,edge,local);
    if(root.dataset.yukinoTheme!==value){
      root.dataset.yukinoTheme=value;
      window.dispatchEvent(new Event('yukino-theme-change'));
    }
    for(const control of buttons){
      if(!control.details.isConnected){buttons.delete(control);continue;}
      const t=words();
      control.summary.title=t.title+' · '+t[preference];
      control.summary.setAttribute('aria-label',control.summary.title);
      control.summary.dataset.appearance=value;
      for(const button of control.options){
        const option=button.dataset.themeOption;
        button.textContent=t[option];
        button.setAttribute('aria-pressed',String(option===preference));
      }
    }
  }
  async function lookup(){
    render();
    if(readAppearance(document.cookie)!=='auto'||busy||Date.now()-lastLookup<10*60_000||!location.hostname.match(/(^|\.)yukino\.bond$/i))return;
    busy=true;lastLookup=Date.now();
    try{
      const response=await fetch('/api/yukino-shell/theme',{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(4000)});
      if(response.ok)edge=(await response.json()).theme;
    }catch{}finally{busy=false;render();}
  }
  function choose(value){
    setSiteAppearance(value);
  }
  window.addEventListener('yukino-theme-preference',()=>{lastLookup=0;void lookup();});
  window.addEventListener('focus',lookup);
  window.addEventListener('pageshow',lookup);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void lookup();});
  new MutationObserver(render).observe(root,{attributes:true,attributeFilter:['lang']});
  setInterval(()=>{if(!document.hidden)void lookup();},60_000);
  document.addEventListener('pointerdown',event=>{for(const c of buttons)if(!c.details.contains(event.target))c.details.open=false;});
  void lookup();
  return {register(control){buttons.add(control);render();},choose};
}

export function startTheme(){
  if(!controller&&location.protocol!=='file:')controller=start();
}

export function mountThemeControl(wrap){
  startTheme();
  if(!controller||wrap.querySelector('[data-yukino-theme-control]'))return;
  const details=document.createElement('details');
  details.dataset.yukinoThemeControl='';details.translate=false;
  const summary=document.createElement('summary');
  summary.innerHTML='<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path class="yukino-theme-moon" d="M20.8 15A9 9 0 0 1 9 3.2 9 9 0 1 0 20.8 15Z"/><g class="yukino-theme-sun"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19m0-14-1.4 1.4M6.4 17.6 5 19"/></g></svg>';
  const menu=document.createElement('div');menu.className='header-popover yukino-theme-options';
  const options=['auto','light','dark'].map(mode=>{
    const b=document.createElement('button');b.type='button';b.dataset.themeOption=mode;
    b.addEventListener('click',()=>{
      details.open=false;summary.focus();controller.choose(mode);
    });
    menu.append(b);return b;
  });
  details.addEventListener('keydown',event=>{if(event.key==='Escape'&&details.open){event.stopPropagation();details.open=false;summary.focus();}});
  details.append(summary,menu);wrap.append(details);
  controller.register({details,summary,options});
}
