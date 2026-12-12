import {knownTranslation} from './labels.mjs';

const languages = ['original','zh','en','ja'];
const endpoint = 'https://tools.yukino.bond/lab/api/translate';
const excluded = 'script,style,pre,code,kbd,textarea,input,svg,canvas,[contenteditable],.notranslate,.account-name,[data-private-content],[translate="no"],[data-yukino-language]';
export function textLanguage(text, hint) {
  if (['zh','en','ja'].includes(hint)) return hint;
  return /[\u3040-\u30ff]/.test(text) ? 'ja' : /\p{Script=Han}/u.test(text) ? 'zh' : 'en';
}

export function startPageTranslation() {
  if (document.documentElement.dataset.yukinoTranslation) return;
  document.documentElement.dataset.yukinoTranslation = 'ready';
  const originalLanguage=document.documentElement.lang||'zh-CN';
  let language = 'original', generation = 0, timer, working = false, retryAt = 0, disposed = false;
  try { language = document.cookie.match(/(?:^|; )yukino_language=(original|zh|en|ja)(?:;|$)/)?.[1] || 'original'; } catch {}
  const records = new WeakMap(), cache = new Map(), pending = new Map();
  let saved = {};
  try { saved = JSON.parse(sessionStorage.getItem('yukino.translations.v1') || '{}'); } catch {}
  for (const [key,value] of Object.entries(saved)) if (typeof value==='string') cache.set(key,value);
  const statusText = {
    original:['原文','Original text'], zh:['翻译中…','部分文字暂未翻译，点击重试'],
    en:['Translating…','Some text could not be translated. Click to retry.'],
    ja:['翻訳中…','一部を翻訳できませんでした。クリックして再試行します。'],
  };
  function showStatus(failed=false) {
    document.querySelectorAll('[data-yukino-language-status]').forEach(n=>{
      const text=failed ? '↻' : working || pending.size ? '…' : '';
      const title=failed ? statusText[language][1] : statusText[language][0];
      if(n.textContent!==text)n.textContent=text;
      if(n.title!==title)n.title=title;
      if(n.getAttribute('aria-label')!==title)n.setAttribute('aria-label',title);
    });
  }
  function mountControls() {
    for (const host of document.querySelectorAll('.nav-tools')) {
      if (host.querySelector('[data-yukino-language]')) continue;
      const wrap=document.createElement('span');wrap.dataset.yukinoLanguage='';wrap.translate=false;
      wrap.style.cssText='display:inline-flex;align-items:center;gap:3px;flex-shrink:0';
      const select=document.createElement('select');select.setAttribute('aria-label','页面语言 / Page language / 表示言語');select.title='正文使用机器翻译，可随时切回原文 / Machine translation / 本文は機械翻訳';
      select.style.cssText='max-width:94px;min-width:0;border:1px solid #dce4eb;border-radius:8px;background:transparent;padding:6px 3px;color:inherit;font:inherit;font-size:12px';
      for(const [value,text] of [['original','原文'],['zh','中文'],['en','English'],['ja','日本語']]){
        const o=document.createElement('option');o.value=value;o.textContent=text;select.append(o);
      }
      select.value=language;
      select.addEventListener('change',()=>setLanguage(select.value));
      const state=document.createElement('button');state.type='button';state.dataset.yukinoLanguageStatus='';
      state.style.cssText='border:0;background:transparent;color:inherit;padding:0 2px;min-width:10px';
      state.addEventListener('click',()=>{retryAt=0;scan();});
      wrap.append(select,state);host.prepend(wrap);
    }
  }
  function setLanguage(value) {
    if (!languages.includes(value)) return;
    language=value;generation++;retryAt=0;pending.clear();
    document.documentElement.lang=value==='original'?originalLanguage:value==='zh'?'zh-CN':value;
    document.cookie='yukino_language='+value+'; Path=/; Max-Age=31536000; SameSite=Lax'+(location.hostname==='yukino.bond'||location.hostname.endsWith('.yukino.bond')?'; Domain=yukino.bond':'')+(location.protocol==='https:'?'; Secure':'');
    document.querySelectorAll('[data-yukino-language] select').forEach(e=>{e.value=value;});
    scan();
  }
  function candidate(node,attr=null) {
    const el=attr?node:node.parentElement;
    if (!el || el.closest(attr?excluded.replace('textarea,input,',''):excluded)) return;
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
    if(trimmed.length>1200 || /https?:\/\/|\S@\S|^[\d\s\p{P}\p{S}]+$/u.test(trimmed))return;
    const known=knownTranslation(trimmed,language);
    const source=textLanguage(trimmed,el.closest('[data-content-language]')?.getAttribute('data-content-language'));
    const key=JSON.stringify([language,source,trimmed]);
    const translated=known??(source===language?trimmed:cache.get(key));
    const format=value=>raw.slice(0,raw.indexOf(trimmed))+value+raw.slice(raw.indexOf(trimmed)+trimmed.length);
    if(translated!==undefined&&translated!==null){apply(format(translated));return;}
    // Keep names, hotkeys and single Latin identifiers intact.
    if(source==='en'&&!/\s/.test(trimmed))return;
    if(!pending.has(key))pending.set(key,{text:trimmed,source,target:language,apply:new Map()});
    pending.get(key).apply.set(record,value=>apply(format(value)));
  }
  function scan() {
    if(disposed)return;
    mountControls();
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
      const res=await fetch(endpoint,{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify({items:batch.map(([,i])=>({text:i.text,source:i.source,target:i.target}))}),signal:AbortSignal.timeout(45000)});
      if(!res.ok)throw Error();
      const data=await res.json();
      if(!Array.isArray(data.translations)||data.translations.length!==batch.length||data.translations.some(x=>typeof x!=='string'))throw Error();
      data.translations.forEach((value,i)=>{cache.set(batch[i][0],value);if(version===generation)batch[i][1].apply.forEach(fn=>fn(value));});
      while(cache.size>1200)cache.delete(cache.keys().next().value);
      try{sessionStorage.setItem('yukino.translations.v1',JSON.stringify(Object.fromEntries(cache)));}catch{}
    }catch{failed=true;if(version===generation)retryAt=Date.now()+30000;for(const [key,item] of batch)if(version===generation)pending.set(key,item);}
    finally{working=false;showStatus(failed);if(!failed&&pending.size)setTimeout(()=>void flush(),150);}
  }
  const observer=new MutationObserver(changes=>{if(changes.every(r=>(r.target.nodeType===1?r.target:r.target.parentElement)?.closest('[data-yukino-language]')))return;clearTimeout(timer);timer=setTimeout(scan,180);});
  observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['title','placeholder','aria-label']});
  const onFocus=()=>{let value;try{value=document.cookie.match(/(?:^|; )yukino_language=(original|zh|en|ja)(?:;|$)/)?.[1];}catch{}if(value&&value!==language)setLanguage(value);else scan();};
  window.addEventListener('focus',onFocus);
  if(language!=='original')document.documentElement.lang=language==='zh'?'zh-CN':language;
  scan();
  return ()=>{disposed=true;pending.clear();observer.disconnect();clearTimeout(timer);window.removeEventListener('focus',onFocus);generation++;document.documentElement.removeAttribute('data-yukino-translation');};
}
