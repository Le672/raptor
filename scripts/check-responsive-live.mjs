// Public layout checks in disposable CI Chrome profiles. Never use a personal browser profile.
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {APPS} from '../shared/pwa/sites.mjs';
import {makeResponsiveEntries} from './responsive-entrypoints.mjs';

const {chromium,webkit,devices}=await import(process.env.RESPONSIVE_PLAYWRIGHT_MODULE||pathToFileURL(resolve('.wrangler/responsive-check/node_modules/playwright/index.mjs')).href);
const engine=process.env.RESPONSIVE_ENGINE||'chrome',mobileOnly=engine==='webkit';
const shard=Number(process.env.RESPONSIVE_SHARD||0),shards=Number(process.env.RESPONSIVE_SHARDS||1);
const out=resolve('.wrangler/responsive-live',`${engine}-${shard}`);await mkdir(out,{recursive:true});
const candidateStyles=process.env.RESPONSIVE_CANDIDATE_STYLES==='1'?await readFile('src/styles/chrome-refresh.css','utf8'):null;
const canonical=[320,360,375,390,414,430,540,768,820,1024,1280,1440,1920,2560,3440,3840];
const toolSource=(await Promise.all(['src/lib/dev-tools.ts','src/lib/toolbox.ts'].map(p=>readFile(p,'utf8')))).join('\n');
const toolIds=[...new Set([...toolSource.matchAll(/\bid:\s*['"]([^'"]+)['"]/g)].map(m=>m[1]))];
if(!toolIds.length)throw Error('The tool registry could not be read');
const roots=APPS.map(app=>`https://${app.host}/`);
const matrix=makeResponsiveEntries(toolIds);
const urls=matrix.map(entry=>entry.url);
const requestedUrls=(process.env.RESPONSIVE_ONLY_URLS||'').split(',').filter(Boolean);
if(requestedUrls.some(url=>!urls.includes(url)))throw Error('Focused checks must use a registered public page');
const selected=(requestedUrls.length?urls.filter(url=>requestedUrls.includes(url)):urls).filter((_,i)=>i%shards===shard);
const report={revision:process.env.RESPONSIVE_REVISION||null,browser:engine==='webkit'?'CI WebKit mobile emulation':'CI Google Chrome',requestedUrls,mobileOnly,candidateStyles:!!candidateStyles,shard,shards,range:mobileOnly?[320,915]:[320,3840],pages:[],errors:[]};
const browser=await (engine==='webkit'?webkit.launch({headless:true}):chromium.launch({channel:'chrome',headless:true,args:['--disable-dev-shm-usage']}));
let context,page;
const requiresTheme=process.env.RESPONSIVE_REQUIRE_THEME==='1';

function inspectLayout(){
  const width=document.documentElement.clientWidth,partial=[],smallInputs=[];
  const visible=el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'&&!el.closest('[hidden],[inert],[aria-hidden="true"]');};
  const describe=el=>{const r=el.getBoundingClientRect();return {tag:el.tagName,id:el.id,classes:String(el.className).slice(0,100),label:(el.getAttribute('aria-label')||el.getAttribute('placeholder')||el.textContent||'').trim().slice(0,90),rect:{x:Math.round(r.x),y:Math.round(r.y),width:Math.round(r.width),height:Math.round(r.height)}};};
  for(const el of document.querySelectorAll('button,input,textarea,select,h1,h2,[role="dialog"]')){
    if(!visible(el))continue;const r=el.getBoundingClientRect();
    if(innerWidth<=760&&el.matches('textarea,select,input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="color"]):not([type="button"]):not([type="submit"])')&&parseFloat(getComputedStyle(el).fontSize)<16)smallInputs.push(describe(el));
    if(r.right<=width+1&&r.left>=-1||r.right<=0||r.left>=width)continue;
    let scrollable=false;for(let p=el.parentElement;p&&p!==document.body;p=p.parentElement)if(/auto|scroll/.test(getComputedStyle(p).overflowX)){scrollable=true;break;}
    if(!scrollable)partial.push({...describe(el),left:Math.round(r.left),right:Math.round(r.right)});
  }
  const header=document.querySelector('#yukino-global-header')||document.querySelector('body header');
  const controls=header?[...header.querySelectorAll('a,button,input,select')].filter(visible):[];
  const overlaps=[];
  for(let i=0;i<controls.length;i++)for(let j=i+1;j<controls.length;j++){
    const a=controls[i],b=controls[j];if(a.contains(b)||b.contains(a))continue;
    const x=a.getBoundingClientRect(),y=b.getBoundingClientRect();
    if(Math.min(x.right,y.right)-Math.max(x.left,y.left)>2&&Math.min(x.bottom,y.bottom)-Math.max(x.top,y.top)>2)overlaps.push([describe(a),describe(b)]);
  }
  const overflow=Math.max(0,document.documentElement.scrollWidth-width),overflowSources=[];
  if(overflow>1)for(const el of document.querySelectorAll('body *')){
    const r=el.getBoundingClientRect();if(!r.width||!r.height||r.right<=width+1||getComputedStyle(el).visibility==='hidden')continue;
    let clipped=false;for(let p=el.parentElement;p&&p!==document.body;p=p.parentElement)if(/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX)){clipped=true;break;}
    if(!clipped)overflowSources.push({...describe(el),classes:el.getAttribute('class')||'',left:Math.round(r.left),right:Math.round(r.right)});
    if(overflowSources.length>=12)break;
  }
  const wideScrollers=overflow>1?[...document.querySelectorAll('body *')].filter(el=>el.clientWidth>0&&el.scrollWidth>el.clientWidth+1&&getComputedStyle(el).overflowX==='visible').slice(0,80).map(el=>({...describe(el),clientWidth:el.clientWidth,scrollWidth:el.scrollWidth,overflow:getComputedStyle(el).overflowX,position:getComputedStyle(el).position})):[];
  return {viewport:innerWidth,height:innerHeight,clientWidth:width,scrollWidth:document.documentElement.scrollWidth,
    overflow,overflowSources,wideScrollers,partial:partial.slice(0,8),smallInputs:smallInputs.slice(0,8),overlaps:overlaps.slice(0,6)};
}
function cssBreakpoints(){
  const points=new Set();function scan(rules){for(const r of rules){if(r.conditionText)for(const m of r.conditionText.matchAll(/(?:min|max)-width\s*:\s*(\d+(?:\.\d+)?)(px|rem|em)/g)){const n=Number(m[1])*(m[2]==='px'?1:16);if(n>=320&&n<=3840)points.add(n);}if(r.cssRules)scan(r.cssRules);}}
  for(const sheet of document.styleSheets){try{scan(sheet.cssRules);}catch{}}
  return [...points].sort((a,b)=>a-b);
}
async function open(url,mobile=false,standalone=false){
  context=await browser.newContext({...(mobile?devices[engine==='webkit'?'iPhone 15':'Pixel 7']:{}),viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:mobile,hasTouch:mobile,reducedMotion:'reduce',serviceWorkers:'block',extraHTTPHeaders:{DNT:'1'}});
  await context.addInitScript(({standalone})=>{
    Object.defineProperty(navigator,'doNotTrack',{get:()=> '1'});
    if(standalone){Object.defineProperty(navigator,'standalone',{get:()=>true});const native=matchMedia.bind(window);window.matchMedia=query=>query==='(display-mode: standalone)'?Object.defineProperty(native(query),'matches',{value:true}):native(query);}
  },{standalone});
  page=await context.newPage();
  // Preview candidate shared CSS only inside this disposable test context.
  // CSP, credentials and production responses remain unchanged.
  if(candidateStyles&&!/\/(age-of-nations|fog-harbor-files|metro-atelier)\//.test(new URL(url).pathname)){
    await context.route(/https:\/\/[^/]+\.yukino\.bond\/(?:assets|yukino-shell)\/[^?]+\.css(?:\?.*)?$/,async route=>{
      const response=await route.fetch();
      if(response.ok()&&response.headers()['content-type']?.includes('text/css'))await route.fulfill({response,body:await response.text()+'\n'+candidateStyles});
      else await route.fulfill({response});
    });
  }
  const response=await page.goto(url,{waitUntil:'domcontentloaded',timeout:45000});
  if(!response||response.status()>=400)throw Error(`Document HTTP ${response?.status()}`);
  await page.waitForFunction(()=>document.body.innerText.length>60&&!document.body.innerText.includes('正在打开页面…'),{},{timeout:25000});
  if(!/\/(age-of-nations|fog-harbor-files|metro-atelier)\//.test(new URL(url).pathname))await page.locator('.collection-header').waitFor({state:'attached',timeout:15000});
  await page.waitForLoadState('networkidle',{timeout:6000}).catch(()=>{});
  await page.evaluate(()=>Promise.race([document.fonts.ready,new Promise(r=>setTimeout(r,4000))]));
  // A loading placeholder cannot exercise the native driver selectors or timing table.
  if(new URL(url).hostname==='f1.yukino.bond'&&new URL(url).searchParams.get('tab')==='live'){
    const ready=()=>document.querySelectorAll('.f1-compare-selects select option').length>=4&&document.querySelector('.f1-timing-scroll tbody tr');
    try{await page.waitForFunction(ready,{},{timeout:45000});}
    catch{
      await page.reload({waitUntil:'domcontentloaded'});
      await page.waitForFunction(ready,{},{timeout:45000});
    }
  }
  const title=await page.title();if(!/Yukino|姬漫|轻小说|雾港|列国|换乘/i.test(title))throw Error(`Unexpected document: ${title}`);
  const theme=await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--yk-accent').trim());
  if(requiresTheme&&!theme&&!/\/(age-of-nations|fog-harbor-files|metro-atelier)\//.test(new URL(url).pathname))throw Error('Shared theme is not deployed on this document');
  return {title,finalUrl:page.url(),theme:theme||null};
}
async function measure(entry,width,height,mode){
  await page.setViewportSize({width,height});
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const result=await page.evaluate(inspectLayout);
  if(result.overflow>1)result.scrollProbe=await page.evaluate(async()=>{const x=scrollX,y=scrollY;scrollTo(document.documentElement.scrollWidth,y);await new Promise(requestAnimationFrame);const moved=scrollX;scrollTo(x,y);return {maxScrollX:moved,bodyOverflow:getComputedStyle(document.body).overflowX,rootOverflow:getComputedStyle(document.documentElement).overflowX,visualWidth:visualViewport?.width};});
  if(result.viewport!==width)throw Error(`Viewport ${result.viewport} differs from requested ${width}`);
  const bad=result.overflow>1||result.partial.length>0||result.smallInputs.length>0||result.overlaps.length>0;
  entry.measurements.push({mode,...result,passed:!bad});
  if(bad&&entry.screenshots.length<5){const file=`${entry.id}-${mode}-${width}x${height}.png`;await page.screenshot({path:resolve(out,file)});entry.screenshots.push(file);if(!entry.fullDocument){entry.fullDocument=`${entry.id}-full.png`;await page.screenshot({path:resolve(out,entry.fullDocument),fullPage:true});}}
  else if(!bad&&((mode==='desktop'&&(width===390||width===1440))||(mode==='touch'&&width===390&&roots.includes(entry.url)))){const file=`${entry.id}-${mode}-${width}.png`;await page.screenshot({path:resolve(out,file)});}
}
async function interactions(entry){
  await page.setViewportSize({width:320,height:568});
  const menu=page.getByRole('button',{name:/^(站点菜单|展开侧栏|打开菜单)$/}).filter({visible:true}).first();
  if(await menu.count()){
    await menu.click();await measure(entry,320,568,'menu-open');
    await page.keyboard.press('Escape');
    if(await menu.isVisible()&&await menu.getAttribute('aria-expanded')==='true')await menu.click();
    entry.interactions.push('mobile menu opened and closed');
  }
  const search=page.getByRole('button',{name:/^搜索站内(内容|入口)$/}).filter({visible:true}).first();
  if(await search.count()){
    await search.click();const dialog=page.locator('[role="dialog"]:visible,.yukino-navigation-search:visible').first();
    await dialog.waitFor({state:'visible',timeout:6000});await measure(entry,320,568,'search-open');
    await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden',timeout:6000});entry.interactions.push('search opened and closed with Escape');
  }
}
async function checkFloatingControls(entry){
  const measured=await page.evaluate(async()=>{
    scrollTo(0,Math.min(1200,document.documentElement.scrollHeight));
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const install=document.querySelector('#yukino-install-app')?.shadowRoot?.querySelector('button.launcher');
    const top=document.querySelector('.back-to-top,[data-yukino-back-to-top]');
    if(!install||!top)return null;
    const a=install.getBoundingClientRect(),b=top.getBoundingClientRect();
    if(!a.width||!a.height||!b.width||!b.height||getComputedStyle(top).visibility==='hidden')return null;
    return Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1;
  });
  if(measured===true)throw Error('Install and back-to-top controls overlap');
  if(measured===false)entry.interactions.push('Visible install and back-to-top do not overlap');
}
async function checkLanguageMenu(entry,width){
  await page.setViewportSize({width,height:width<901?660:900});
  const trigger=page.locator('.brand-lockup [data-language-trigger]');
  await trigger.click();
  const options=page.locator('.language-popover [data-language-option]');
  await options.first().waitFor({state:'visible'});
  const obscured=await options.evaluateAll(items=>items.filter(item=>{
    const r=item.getBoundingClientRect();
    return [r.left+5,r.right-5].some(x=>!item.contains(document.elementFromPoint(x,r.top+r.height/2)));
  }).map(item=>item.textContent));
  if(await options.count()!==4||obscured.length)throw Error(`Language menu obscured at ${width}px: ${obscured.join(', ')}`);
  await page.keyboard.press('Escape');
  await page.locator('.language-popover').waitFor({state:'hidden'});
  entry.interactions.push(`Language menu options clear of the sidebar at ${width}px`);
}
try{
  for(const [i,url]of selected.entries()){
    const entry={id:`page-${shard}-${i}`,url,kind:matrix.find(x=>x.url===url).kind,measurements:[],interactions:[],screenshots:[],errors:[]};report.pages.push(entry);
    try{
      if(!mobileOnly){
        Object.assign(entry,await open(url));const points=await page.evaluate(cssBreakpoints);entry.breakpoints=points;
        const widths=[...new Set([...canonical,...points.flatMap(n=>[Math.floor(n)-1,Math.floor(n),Math.floor(n)+1])])].filter(n=>n>=320&&n<=3840).sort((a,b)=>a-b);
        for(const width of widths)await measure(entry,width,width<768?844:900,'desktop');
        if(!candidateStyles&&['https://www.yukino.bond/','https://speed.yukino.bond/'].includes(url)){
          await checkLanguageMenu(entry,901);
          await checkLanguageMenu(entry,1440);
        }
        await context.close();
      }
      Object.assign(entry,{touch:await open(url,true)});
      for(const [width,height]of [[320,568],[375,667],[390,844],[414,896],[430,932],[768,1024],[820,1180],[844,390],[915,412]])await measure(entry,width,height,'touch');
      await interactions(entry);
      await checkFloatingControls(entry);
      if(entry.kind==='guest-gate'){
        const res=await context.request.get(new URL('/api/user-hub?action=analytics',url).href,{timeout:15000});
        if(res.status()!==401||!res.headers()['cache-control']?.includes('no-store'))throw Error('Admin analytics guest gate was not verified');
        entry.interactions.push('Guest receives 401 from private analytics; no privileged UI test performed');
      }
      if(!candidateStyles&&['https://www.yukino.bond/','https://speed.yukino.bond/'].includes(url))await checkLanguageMenu(entry,320);
      if(!candidateStyles&&(roots.includes(url)||['https://user.yukino.bond/','https://videodl.yukino.bond/'].includes(url))){
        for(const [prefix,lang] of [['cn','zh-CN'],['en','en'],['jp','ja']]){
          const address=new URL(url);address.pathname='/'+prefix+'/';
          const response=await context.request.get(address.href,{timeout:15000});
          const body=await response.text();
          if(!response.ok()||new URL(response.url()).pathname!==address.pathname
            ||response.headers()['content-language']!==lang||!/<html\b/i.test(body))throw Error(`Localized landing failed: ${address.href} (HTTP ${response.status()})`);
        }
        entry.interactions.push('All three localized URLs return the site document');
      }
      if(!candidateStyles&&['https://tools.yukino.bond/','https://news.yukino.bond/','https://www.yukino.bond/login'].includes(url)){
        const language=page.locator('.brand-lockup [data-language-trigger]');
        const choose=async(target,prefix)=>{
          await language.click();
          const expected=new URL(url);
          if(prefix)expected.pathname='/'+prefix+expected.pathname;
          await Promise.all([page.waitForURL(expected.href,{timeout:15000}),page.locator(`[data-language-option="${target}"]`).click()]);
          await language.waitFor({state:'visible'});
        };
        for(const [target,prefix] of [['zh','cn'],['en','en'],['ja','jp']]){
          await choose(target,prefix);
          if(target!=='zh'&&url==='https://tools.yukino.bond/')await page.getByRole('button',{name:target==='en'?'Security':'セキュリティ',exact:true}).waitFor({state:'visible',timeout:10000});
          for(const width of mobileOnly?[320,390,768]:[320,390,768,1440])await measure(entry,width,width<768?844:900,`translated-ui-${target}`);
        }
        await choose('original','');entry.interactions.push('Chinese, English and Japanese URL paths and layout, then restored original');
      }
      await context.close();
      if(roots.includes(url)){
        await open(url,true,true);for(const [width,height]of [[320,568],[390,844],[768,1024],[844,390]])await measure(entry,width,height,'standalone-emulation');
        await context.close();
      }
    }catch(error){entry.errors.push(String(error).slice(0,400));if(page&&!page.isClosed())await page.screenshot({path:resolve(out,`${entry.id}-error.png`)}).catch(()=>{});await context?.close().catch(()=>{});}
    entry.passed=entry.errors.length===0&&entry.measurements.length>0&&entry.measurements.every(r=>r.passed);
    console.log(JSON.stringify({url,checks:entry.measurements.length,passed:entry.passed,errors:entry.errors,failures:entry.measurements.filter(r=>!r.passed).map(r=>({mode:r.mode,width:r.viewport,overflow:r.overflow,overflowSources:r.overflowSources,wideScrollers:r.wideScrollers,scrollProbe:r.scrollProbe,partial:r.partial,smallInputs:r.smallInputs,overlaps:r.overlaps})).slice(0,3)}));
    await writeFile(resolve(out,'results.json'),JSON.stringify(report,null,2));
  }
}catch(error){report.errors.push(String(error));}finally{
  report.summary={pages:report.pages.length,checks:report.pages.reduce((n,p)=>n+p.measurements.length,0),failedPages:report.pages.filter(p=>!p.passed).map(p=>p.url)};
  await writeFile(resolve(out,'results.json'),JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify(report.summary));
}
if(report.errors.length||report.summary.failedPages.length)process.exitCode=1;
