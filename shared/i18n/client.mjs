import {mountThemeControl} from '../theme/browser.mjs';
import {splitLocalePath,localePath,languageCookie,localizedHref,isPagePath} from './routes.mjs';
import {translateTexts} from './transport.mjs';
import {knownTranslation} from './labels.mjs';
import {protectTerms} from './terms.mjs';

const languages = ['original','zh','en','ja'];
const excluded = 'script,style,pre,code,kbd,textarea,input,svg,canvas,[contenteditable],.notranslate,.account-name,[data-private-content],[translate="no"],[data-yukino-language]';
export function textLanguage(text, hint) {
  if (['zh','en','ja'].includes(hint)) return hint;
  return /[\u3040-\u30ff]/.test(text) ? 'ja' : /\p{Script=Han}/u.test(text) ? 'zh' : 'en';
}

export function startPageTranslation({navigate=url=>window.location.assign(url)} = {}) {
  if (document.documentElement.dataset.yukinoTranslation) return;
  document.documentElement.dataset.yukinoTranslation = 'ready';
  const originalLanguage=document.documentElement.lang||'zh-CN';
  let language = splitLocalePath(location.pathname).language || 'original', generation = 0, timer, working = false, retryAt = 0, disposed = false, translationFailed = false;
  try { language = splitLocalePath(location.pathname).language || languageCookie(document.cookie); } catch {}
  const records = new WeakMap(), cache = new Map(), pending = new Map();
  let saved = {};
  try { saved = JSON.parse(sessionStorage.getItem('yukino.translations.v1') || '{}'); } catch {}
  for (const [key,value] of Object.entries(saved)) if (typeof value==='string') cache.set(key,value);
  const languageNames={original:'默认 / Original / 元の言語',zh:'中文',en:'English',ja:'日本語'};
  const inMailWorkspace=element=>
    (['mail.yukino.bond','webmail.3584643854.workers.dev'].includes(location.hostname)||document.body.dataset.yukinoSite==='mail')
    &&!element.closest('#yukino-global-header,.yukino-navigation-search');
  function closeLanguages(focus=false){document.querySelectorAll('[data-yukino-language]').forEach(w=>{const b=w.querySelector('[data-language-trigger]'),m=w.querySelector('[role="menu"]');if(m)m.hidden=true;if(b)b.setAttribute('aria-expanded','false');if(focus)b?.focus();});}
  function showStatus() {
    for(const wrap of document.querySelectorAll('[data-yukino-language]')){
      const button=wrap.querySelector('[data-language-trigger]');
      button?.setAttribute('aria-busy',String(working||pending.size>0));
      if(button)button.title='页面语言 / Page language / 表示言語 · '+languageNames[language];
      for(const item of wrap.querySelectorAll('[data-language-option]'))item.setAttribute('aria-checked',String(item.dataset.languageOption===language));
      const state=wrap.querySelector('[data-language-state]');
      if(state){state.textContent=translationFailed?'部分正文暂未翻译':working||pending.size?'正在翻译':'';state.hidden=!state.textContent;}
      const retry=wrap.querySelector('[data-language-retry]');if(retry)retry.hidden=!translationFailed;
    }
  }
  function mountControls() {
    const hosts=document.querySelectorAll('.collection-header .brand-lockup');
    for(const host of hosts.length?hosts:document.querySelectorAll('.nav-tools')){
      if(host.querySelector('[data-yukino-language]'))continue;
      const wrap=document.createElement('div');wrap.dataset.yukinoLanguage='';wrap.className='language-control';wrap.translate=false;
      const button=document.createElement('button');button.type='button';button.className='language-trigger';button.dataset.languageTrigger='';button.setAttribute('aria-label','页面语言 / Page language / 表示言語');button.setAttribute('aria-haspopup','menu');button.setAttribute('aria-expanded','false');
      button.innerHTML='<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="m5 8 6 6m-7 0 6-6 2-3H2m5-3v3m8 7 4 9m-8 0 4-9m-2 6h5"/></svg>';
      const menu=document.createElement('div');menu.className='header-popover language-popover';menu.setAttribute('role','menu');menu.setAttribute('aria-label','选择页面语言');menu.hidden=true;
      for(const value of languages){const item=document.createElement('button');item.type='button';item.dataset.languageOption=value;item.setAttribute('role','menuitemradio');item.textContent=languageNames[value];item.addEventListener('click',()=>{closeLanguages();setLanguage(value);});menu.append(item);}
      const state=document.createElement('p');state.dataset.languageState='';state.setAttribute('role','status');state.hidden=true;
      const retry=document.createElement('button');retry.type='button';retry.dataset.languageRetry='';retry.textContent='重试正文翻译';retry.hidden=true;retry.addEventListener('click',()=>{retryAt=0;translationFailed=false;scan();});
      menu.append(state,retry);wrap.append(button,menu);host.append(wrap);mountThemeControl(wrap);
      const open=()=>{closeLanguages();menu.hidden=false;button.setAttribute('aria-expanded','true');menu.querySelector('[aria-checked="true"]')?.focus();};
      button.addEventListener('click',()=>{if(menu.hidden)open();else closeLanguages();});
      wrap.addEventListener('click',event=>{if(event.target.closest?.('[data-yukino-theme-control]'))closeLanguages();});
      wrap.addEventListener('keydown',event=>{if(event.target.closest?.('[data-yukino-theme-control]'))return;if(event.key==='Escape'){event.preventDefault();closeLanguages(true);}else if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){event.preventDefault();if(menu.hidden)open();const items=[...menu.querySelectorAll('[data-language-option]')],at=items.indexOf(document.activeElement),next=event.key==='Home'?0:event.key==='End'?items.length-1:(at+(event.key==='ArrowUp'?-1:1)+items.length)%items.length;items[next]?.focus();}});
    }
  }
  function updateLinks(){
    for(const a of document.querySelectorAll('a[href]')){
      if(inMailWorkspace(a)||a.closest('[data-private-content]'))continue;
      const raw=a.getAttribute('href');if(!raw||a.hasAttribute('download')||raw.startsWith('#')||/^(?:mailto:|tel:|javascript:|data:|blob:)/i.test(raw))continue;
      try{const href=localizedHref(raw,language,location.href);if(href!==a.href)a.href=href;}catch{}
    }
  }
  function setLanguage(value) {
    if(!languages.includes(value))return;
    language=value;generation++;retryAt=0;translationFailed=false;pending.clear();
    document.documentElement.lang=value==='original'?originalLanguage:value==='zh'?'zh-CN':value;
    document.cookie='yukino_language='+value+'; Path=/; Max-Age=31536000; SameSite=Lax'+(location.hostname==='yukino.bond'||location.hostname.endsWith('.yukino.bond')?'; Domain=yukino.bond':'')+(location.protocol==='https:'?'; Secure':'');
    scan();
    if(isPagePath(location.pathname)){const target=new URL(location.href);target.pathname=localePath(target.pathname,value);if(target.href!==location.href)navigate(target.href);}
  }
  function candidate(node,attr=null) {
    const el=attr?node:node.parentElement;
    if (!el || inMailWorkspace(el) || el.closest(attr?excluded.replace('textarea,input,',''):excluded)) return;
    const text=attr?node.getAttribute(attr):node.nodeValue;
    if (!text || !text.trim()) return;
    let fields=records.get(node);if(!fields){fields=new Map();records.set(node,fields);}
    let record=fields.get(attr);
    if(!record || text!==record.last){record={node,attr,original:text,last:text};fields.set(attr,record);}
    const raw=record.original, trimmed=raw.trim();
    const apply=value=>{
      if(!node.isConnected)return;
      const current=attr?node.getAttribute(attr):node.nodeValue;
      if(current!==record.last||current===value)return;
      record.last=value;if(attr)node.setAttribute(attr,value);else node.nodeValue=value;
    };
    if(language==='original'){apply(raw);return;}
    const format=value=>raw.slice(0,raw.indexOf(trimmed))+value+raw.slice(raw.indexOf(trimmed)+trimmed.length);
    const terms=protectTerms(trimmed);
    if(terms?.isNameOnly){apply(raw);return;}
    const known=knownTranslation(trimmed,language);
    if(!terms&&known!==null){apply(format(known));return;}
    if(trimmed.length>1200 || /https?:\/\/|\S@\S|^[\d\s\p{P}\p{S}]+$/u.test(trimmed))return;
    const source=textLanguage(trimmed,el.closest('[data-content-language]')?.getAttribute('data-content-language'));
    if(source===language){apply(raw);return;}
    const requestText=terms?.masked??trimmed;
    const key=JSON.stringify(terms?['terms',language,source,requestText]:[language,source,requestText]);
    const applyTranslation=value=>apply(format(terms?terms.restore(value):value));
    const translated=cache.get(key);
    if(translated!==undefined&&translated!==null){applyTranslation(translated);return;}
    // Keep names, hotkeys and single Latin identifiers intact.
    if(source==='en'&&!/\s/.test(trimmed))return;
    if(!pending.has(key))pending.set(key,{text:requestText,source,target:language,apply:new Map()});
    pending.get(key).apply.set(record,applyTranslation);
  }
  function scan() {
    if(disposed)return;
    mountControls();updateLinks();
    for(const [key,item] of pending){for(const record of item.apply.keys())if(!record.node.isConnected)item.apply.delete(record);if(!item.apply.size)pending.delete(key);}
    const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
    for(let node;node=walker.nextNode();)candidate(node);
    for(const el of document.querySelectorAll('[title],[placeholder],[aria-label]'))
      for(const attr of ['title','placeholder','aria-label'])if(el.hasAttribute(attr))candidate(el,attr);
    void flush();showStatus();
  }
  async function flush() {
    if(disposed||working||language==='original'||!pending.size||Date.now()<retryAt)return;
    working=true;const version=generation, batch=[];let chars=0;
    for(const [key,item] of pending){if(batch.length>=16||chars+item.text.length>3600)break;batch.push([key,item]);chars+=item.text.length;pending.delete(key);}
    showStatus();
    let failed=false;
    try{
      const translations=await translateTexts(batch.map(([,i])=>({text:i.text,source:i.source,target:i.target})));
      if(version===generation)translationFailed=false;
      translations.forEach((value,i)=>{cache.set(batch[i][0],value);if(version===generation)batch[i][1].apply.forEach(fn=>fn(value));});
      while(cache.size>1200)cache.delete(cache.keys().next().value);
      try{sessionStorage.setItem('yukino.translations.v1',JSON.stringify(Object.fromEntries(cache)));}catch{}
    }catch(error){console.warn('[translation]','request-failed',typeof error?.status==='number'?error.status:'transport');failed=true;if(version===generation){retryAt=Date.now()+30000;translationFailed=true;}for(const [key,item] of batch)if(version===generation)pending.set(key,item);}
    finally{working=false;showStatus();if((!failed||version!==generation)&&pending.size)setTimeout(()=>void flush(),150);}
  }
  const observer=new MutationObserver(changes=>{if(changes.every(r=>(r.target.nodeType===1?r.target:r.target.parentElement)?.closest('[data-yukino-language]')))return;clearTimeout(timer);timer=setTimeout(scan,180);});
  observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['title','placeholder','aria-label','href']});
  const onFocus=()=>{let value=splitLocalePath(location.pathname).language;try{value ||= languageCookie(document.cookie);}catch{}if(value&&value!==language)setLanguage(value);else scan();};
  const onOutside=event=>{if(!event.target.closest?.('[data-yukino-language]'))closeLanguages();};document.addEventListener('pointerdown',onOutside);
  window.addEventListener('focus',onFocus);
  if(language!=='original')document.documentElement.lang=language==='zh'?'zh-CN':language;
  scan();
  return ()=>{disposed=true;pending.clear();observer.disconnect();clearTimeout(timer);window.removeEventListener('focus',onFocus);document.removeEventListener('pointerdown',onOutside);generation++;document.documentElement.removeAttribute('data-yukino-translation');};
}
