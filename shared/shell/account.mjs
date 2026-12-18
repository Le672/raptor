import {localizedHref,splitLocalePath} from '../i18n/routes.mjs';
import {portalLoginHref} from '../auth-return.mjs';
export function startAccountMenu(host) {
  host.replaceChildren();
  const button=document.createElement('button');button.type='button';button.className='account-avatar';button.setAttribute('aria-label','账户菜单');button.setAttribute('aria-haspopup','menu');button.setAttribute('aria-expanded','false');button.translate=false;
  const menu=document.createElement('div');menu.className='header-popover account-popover';menu.setAttribute('role','menu');menu.setAttribute('aria-label','账户选项');menu.hidden=true;host.append(button,menu);
  const close=()=>{menu.hidden=true;button.setAttribute('aria-expanded','false');};
  let displayed;
  const indicate=label=>{button.title=label;button.setAttribute('aria-label',label);};
  const render=user=>{
    const label=user?'账户菜单：'+user.name:user===null?'账户菜单：未登录':'账户菜单：正在确认登录状态';
    indicate(label);
    const key=user?user.role+':'+user.name:user===null?'guest':'pending';
    if(displayed===key)return;
    displayed=key;
    button.textContent=user?(Array.from(user.name).length<=5?user.name:Array.from(user.name).slice(0,2).join('')):user===null?'访':'…';menu.replaceChildren();
    if(user){const name=document.createElement('span');name.className='account-name';name.translate=false;name.textContent=user.name;menu.append(name);}
    const entries=user?[['个人中心','https://user.yukino.bond/'],...(user.role==='admin'?[['管理台','https://user.yukino.bond/admin']]:[])]:[['登录','https://www.yukino.bond/login'],['注册','https://www.yukino.bond/register']];
    for(const [text,href]of entries){const a=document.createElement('a');a.setAttribute('role','menuitem');a.textContent=text;if(href==='https://www.yukino.bond/login'){a.dataset.yukinoDirectLogin='';a.href=portalLoginHref(location.href, { interactive: true });}else a.href=localizedHref(href,splitLocalePath(location.pathname).language||'original');menu.append(a);}
  };
  const syncLoginHref=()=>{const login=menu.querySelector('[data-yukino-direct-login]');if(login)login.href=portalLoginHref(location.href, { interactive: true });};
  render(undefined);
  button.addEventListener('click',()=>{const open=menu.hidden;close();if(open){void refresh();syncLoginHref();menu.hidden=false;button.setAttribute('aria-expanded','true');menu.querySelector('a')?.focus();}});
  document.addEventListener('pointerdown',event=>{if(!host.contains(event.target))close();});
  host.addEventListener('keydown',event=>{if(event.key==='Escape'){close();button.focus();}else if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){event.preventDefault();syncLoginHref();menu.hidden=false;button.setAttribute('aria-expanded','true');const items=[...menu.querySelectorAll('[role=menuitem]')],at=items.indexOf(document.activeElement),index=event.key==='Home'?0:event.key==='End'?items.length-1:(at+(event.key==='ArrowUp'?-1:1)+items.length)%items.length;items[index]?.focus();}});
  let lastCompleted=-Infinity, refreshing=false, retry=false, active=true;
  async function refresh(force=false){
    if(!active||document.visibilityState==='hidden')return;
    if(refreshing){retry ||= force;return;}
    if(!force&&Date.now()-lastCompleted<2000)return;
    refreshing=true;
    try{
      const response=await fetch('/api/yukino-shell/account',{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'},signal:AbortSignal.timeout(6000)});
      if(response.ok){
        const value=await response.json();
        if(!active||retry)return;
        if(!value?.unavailable&&(value?.user===null||typeof value?.user?.name==='string'&&['admin','user'].includes(value.user.role))){render(value.user);return;}
      }
      if(active&&!retry)indicate('账户菜单：暂时无法确认登录状态');
    }catch{if(active&&!retry)indicate('账户菜单：暂时无法确认登录状态');}
    finally{
      lastCompleted=Date.now();refreshing=false;
      if(retry){retry=false;void refresh(true);}
    }
  }
  const recheck=()=>{void refresh();};
  const sessionChanged=()=>{void refresh(true);};
  const storageChanged=event=>{if(event.key==='yukino-app-session-event')sessionChanged();};
  const pageRestored=event=>{if(event.persisted)sessionChanged();else recheck();};
  void refresh();
  window.addEventListener('focus',recheck);
  window.addEventListener('pageshow',pageRestored);
  document.addEventListener('visibilitychange',recheck);
  window.addEventListener('yukino-app-session',sessionChanged);
  window.addEventListener('storage',storageChanged);
  return ()=>{
    active=false;
    window.removeEventListener('focus',recheck);
    window.removeEventListener('pageshow',pageRestored);
    document.removeEventListener('visibilitychange',recheck);
    window.removeEventListener('yukino-app-session',sessionChanged);
    window.removeEventListener('storage',storageChanged);
  };
}
