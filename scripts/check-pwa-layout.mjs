import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {isAppWindow,observeAppWindow,applyAppWindowLayout} from '../shared/pwa/display-mode.mjs';
import {siteNavigation} from '../shared/shell/navigation.mjs';
const {chromium,devices}=await import(process.env.PWA_PLAYWRIGHT_MODULE||pathToFileURL(resolve('.wrangler/pwa-check/node_modules/playwright/index.mjs')).href);
const root=process.cwd(),out=resolve('.wrangler/pwa-layout');await mkdir(out,{recursive:true});
const entries=siteNavigation.map(n=>({...n,href:n.href||'https://www.yukino.bond'+n.to,icon:'<svg class="nav-section-icon" width="17" height="17" aria-hidden="true"><circle cx="8" cy="8" r="6"/></svg>'}));
const runtime=(await readFile('shared/shell/client.js','utf8')).replace('__YUKINO_NAVIGATION__',JSON.stringify(entries)).replace('__YUKINO_SITE__','"ln"').replace('__YUKINO_APP_WINDOW__',`const isAppWindow=${isAppWindow.toString()};const observeAppWindow=${observeAppWindow.toString()};const applyAppWindowLayout=${applyAppWindowLayout.toString()};`);
const html=`<!doctype html><html data-theme="dark"><head><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><link rel="stylesheet" href="/novel/src/style.css"><link rel="stylesheet" href="/novel/src/sources.css"><link rel="stylesheet" href="/src/styles/chrome-refresh.css"><link rel="stylesheet" href="/shared/shell/independent.css"></head><body><div id="root"><div class="app"><aside class="sidebar"><nav><a href="/">发现故事</a><a href="/shelf">我的书架</a></nav></aside><div class="main"><header class="topbar"><span class="mobile-brand">轻小说书房</span></header><main class="content"><h2 class="book-title">测试书目</h2><p>书房内容</p><form class="search-form"><input aria-label="搜索书目"></form><div class="selects"><select aria-label="书源"><option>全部书源</option></select></div></main></div><nav class="mobile-nav"><a href="/">发现</a><a href="/shelf">书架</a></nav></div></div><script src="/shell.js"></script></body></html>`;
const files=new Map([['/',{type:'text/html',body:html}],['/shell.js',{type:'text/javascript',body:runtime}]]);
for(const p of ['novel/src/style.css','novel/src/sources.css','src/styles/chrome-refresh.css','shared/shell/independent.css'])files.set('/'+p,{type:'text/css',body:await readFile(p)});
files.set('/yukino-shell/avatar.png',{type:'image/png',body:await readFile('public/favicon.png')});
const server=http.createServer((req,res)=>{const f=files.get(new URL(req.url,'http://localhost').pathname);res.writeHead(f?200:404,{'Content-Type':f?.type||'text/plain'});res.end(f?.body||'not found')});await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({headless:true,...(process.env.PWA_CHROME_BINARY?{executablePath:process.env.PWA_CHROME_BINARY,args:['--no-sandbox','--disable-gpu']}:{channel:'chrome'})});
try{
 for(const device of ['iPhone 15','iPhone SE']) for(const mode of ['browser','reduced-motion','standalone','ios-standalone']){
  const context=await browser.newContext({...devices[device],reducedMotion:mode==='reduced-motion'?'reduce':'no-preference'});const page=await context.newPage();
  // Chrome does not emulate display-mode through CDP. Supply the platform signal explicitly.
  if(mode==='standalone')await page.addInitScript(()=>{const native=window.matchMedia.bind(window);window.matchMedia=query=>query==='(display-mode: standalone)'?Object.defineProperty(native(query),'matches',{value:true}):native(query);});
  if(mode==='ios-standalone')await page.addInitScript(()=>Object.defineProperty(navigator,'standalone',{get:()=>true}));
  await page.goto('http://127.0.0.1:'+server.address().port);await page.locator('#yukino-global-header').waitFor({state:'attached'});
  const state=await page.evaluate(()=>{const h=document.querySelector('#yukino-global-header'),s=h.querySelector('.search-toggle'),book=document.querySelector('.book-title');return{header:getComputedStyle(h).display,sidebar:getComputedStyle(document.querySelector('.sidebar')).display,padding:getComputedStyle(document.body).paddingLeft,brandAlignment:Math.abs((h.querySelector('.brand').getBoundingClientRect().top+h.querySelector('.brand').getBoundingClientRect().bottom-s.getBoundingClientRect().top-s.getBoundingClientRect().bottom)/2),searchWidth:s.getBoundingClientRect().width,searchHeight:s.getBoundingClientRect().height,label:getComputedStyle(s.querySelector('.nav-search-label')).display,bodyWidth:document.documentElement.scrollWidth,bookColor:getComputedStyle(book).color,contentTop:book.getBoundingClientRect().top,independent:document.body.classList.contains('yukino-independent')}});
  await page.screenshot({path:resolve(out,device.replace(/ /g,'-')+'-'+mode+'.png')});console.log(device,mode,JSON.stringify(state));
  if(['browser','reduced-motion'].includes(mode)){assert.notEqual(state.header,'none');assert.equal(state.sidebar,'none');assert.ok(state.searchWidth>=44&&state.searchHeight>=44,JSON.stringify(state));assert.equal(state.label,'none');assert.ok(state.brandAlignment<=2,JSON.stringify(state));}
  else{assert.equal(state.header,'none');assert.equal(state.sidebar,'none');assert.equal(state.padding,'0px');assert.equal(state.independent,false);assert.ok(state.contentTop<150,JSON.stringify(state));const channels=state.bookColor.match(/\d+/g).map(Number);assert.ok(channels.slice(0,3).every(n=>n>120),'Dark book text must remain readable: '+state.bookColor);}
  for (const input of ['.search-form input','.selects select']) assert.ok(await page.locator(input).evaluate(el=>parseFloat(getComputedStyle(el).fontSize)>=16), input+' needs a readable mobile input font');
  assert.ok(state.bodyWidth<=devices[device].viewport.width,JSON.stringify(state));
  if(mode==='browser'||mode==='reduced-motion'){
    const nav=page.locator('#portal-navigation');
    const strip=await nav.evaluate(el=>{
      const links=[...el.querySelectorAll('a')],first=links[0].getBoundingClientRect().top;
      const scrollable=el.scrollWidth>el.clientWidth;
      el.scrollLeft=el.scrollWidth;
      return {scrollable,offset:el.scrollLeft,oneRow:links.every(a=>Math.abs(a.getBoundingClientRect().top-first)<1),
        allIcons:links.every(a=>getComputedStyle(a.querySelector('.nav-section-icon')).display!=='none'),
        touchSize:links.every(a=>a.getBoundingClientRect().height>=44)};
    });
    assert.ok(strip.scrollable&&strip.offset>0&&strip.oneRow&&strip.allIcons&&strip.touchSize,JSON.stringify(strip));
    await page.locator('#yukino-global-header .search-toggle').click({timeout:6000});
    const dialog=page.locator('.yukino-navigation-search');
    await dialog.waitFor({state:'visible'});
    assert.equal(await dialog.evaluate(el=>getComputedStyle(el).animationName),mode==='browser'?'yukino-motion-enter':'none');
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
  }
  await context.close();
 }
}finally{await browser.close();await new Promise(r=>server.close(r));}
