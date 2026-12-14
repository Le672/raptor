// Uses public pages and controlled platform signals; no account or saved data is changed.
import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const {chromium,devices}=await import(process.env.PWA_PLAYWRIGHT_MODULE||pathToFileURL(resolve('.wrangler/pwa-check/node_modules/playwright/index.mjs')).href);
const out=resolve('.wrangler/pwa-live-layout');await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.PWA_CHROME_BINARY?{executablePath:process.env.PWA_CHROME_BINARY,args:['--no-sandbox','--disable-gpu']}:{channel:'chrome'})});
try {
  for(const site of ['ln','novel']) for(const device of ['iPhone 15','iPhone SE']) for(const mode of ['browser','ios-standalone']) {
    const html=await readFile(resolve(site==='ln'?'ln':'fiction','dist','index.html'),'utf8');
    const expected=html.match(/<link rel="stylesheet" href="(\/yukino-shell\/[^"]+\.css)" data-yukino-shell>/)?.[1];
    assert.ok(expected,'Built reader must have a versioned stylesheet');
    const context=await browser.newContext({...devices[device],serviceWorkers:'block'});
    if(mode==='ios-standalone')await context.addInitScript(()=>Object.defineProperty(navigator,'standalone',{get:()=>true}));
    const page=await context.newPage();
    const document=await page.goto(`https://${site}.yukino.bond/?layout-check=${expected.split('/').at(-1)}`,{waitUntil:'domcontentloaded'});
    if(document?.headers()['cf-mitigated']==='challenge'){
      assert.equal(document.status(),403,'Expected the active edge human-verification gate');
      await page.screenshot({path:resolve(out,`${site}-${device.replace(/ /g,"-")}-${mode}-human-check.png`)});
      console.log(JSON.stringify({site,device,mode,edgeHumanVerification:true,readerLayout:'covered by predeployment local browser checks; live challenge not solved'}));
      await context.close();
      continue;
    }
    await page.waitForFunction(path=>[...document.styleSheets].some(sheet=>sheet.href&&new URL(sheet.href).pathname===path),expected,{timeout:20000});
    await page.locator('.mobile-nav').waitFor({state:'visible'});
    await page.locator('#yukino-global-header .brand-lockup [data-language-trigger]').waitFor({state:'attached'});
    const state=await page.evaluate(()=>{
      const header=document.querySelector('#yukino-global-header'),search=header.querySelector('.search-toggle');
      const topbar=document.querySelector('.topbar'),sidebar=document.querySelector('.sidebar');
      return {header:getComputedStyle(header).display,sidebar:getComputedStyle(sidebar).display,
        app:document.documentElement.classList.contains('yukino-app-window'),
        independent:document.body.classList.contains('yukino-independent'),
        top:topbar.getBoundingClientRect().top,headerWidth:topbar.getBoundingClientRect().width,
        searchBelowBrand:search.getBoundingClientRect().top>=header.querySelector('.brand').getBoundingClientRect().bottom,languageByBrand:!!header.querySelector('.brand-lockup [data-language-trigger]'),width:document.documentElement.scrollWidth,searchWidth:search.getBoundingClientRect().width,
        searchHeight:search.getBoundingClientRect().height,
        label:getComputedStyle(search.querySelector('.nav-search-label')).display};
    });
    await page.screenshot({path:resolve(out,`${site}-${device.replace(/ /g,"-")}-${mode}.png`)});
    if(mode==='ios-standalone') {
      await page.getByRole('button',{name:'切换深色主题',exact:true}).click();
      await page.screenshot({path:resolve(out,`${site}-${device.replace(/ /g,"-")}-${mode}-dark.png`)});
      const book=page.locator('.book-title').first();
      if(await book.count()) {
        const color=await book.evaluate(node=>getComputedStyle(node).color);
        assert.ok(color.match(/\d+/g).slice(0,3).map(Number).every(n=>n>120),color);
      }
    }
    console.log(site,device,mode,JSON.stringify(state));
    assert.equal(state.sidebar,'none');assert.ok(state.width<=devices[device].viewport.width,JSON.stringify(state));
    if(mode==='ios-standalone') {
      assert.equal(state.app,true);assert.equal(state.header,'none');
      assert.equal(state.independent,false);assert.ok(state.top<65,JSON.stringify(state));
    } else {
      assert.notEqual(state.header,'none');assert.notEqual(state.label,'none');assert.ok(state.searchBelowBrand&&state.languageByBrand&&state.searchWidth>=state.width-44,JSON.stringify(state));
      assert.ok(state.searchWidth>=44&&state.searchHeight>=44,JSON.stringify(state));
    }
    for(const input of ['.search-form input','.selects select']) {
      const field=page.locator(input).first();
      assert.ok(await field.evaluate(el=>parseFloat(getComputedStyle(el).fontSize)>=16),site+' '+device+' '+input);
    }
    await context.close();
  }
} finally {await browser.close();}
