import { createServer } from 'vite';
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
const server = await createServer({server:{host:"127.0.0.1",port:41789,strictPort:true},logLevel:"error"});
await server.listen();
let browser;
try {
  const chrome = process.env.RAIL_TEST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  browser=await chromium.launch({headless:true,...(existsSync(chrome)?{executablePath:chrome}:{})});
  const errors=[];
  for(const width of [1440,1024,768,390]) for(const dark of [false,true]){
    const context=await browser.newContext({viewport:{width,height:1100},colorScheme:dark?'dark':'light'});
    await context.addCookies([{name:"yukino_theme",value:dark?"dark":"light",url:"http://127.0.0.1:41789"}]);
    await context.route("**/*",async r=>{
      const url=new URL(r.request().url());
      if(url.origin!=="http://127.0.0.1:41789" || url.pathname.startsWith("/api/")) return r.fulfill({status:200,json:{stations:[],user:null}});
      return r.continue();
    });
    const page=await context.newPage();
    for(const [name,view,card,fields] of [
      ["tickets",""," .rail-form",".rail-fields"],
      ["position","position",".rail-position-form",".rail-position-fields"],
      ["transfer","transfer",".rail-transfer-panel",".rail-transfer-primary-fields"]
    ]){
      await page.goto("http://127.0.0.1:41789/cr"+(view?"?view="+view:""),{waitUntil:"domcontentloaded"});
      await page.locator(card+" "+fields).waitFor({state:'visible',timeout:20000});
      const m=await page.locator(card).evaluate((el,{fields,name,dark})=>{
        document.documentElement.classList.toggle("dark",dark);
        const theme=document.documentElement.dataset.yukinoTheme;
        const heading=el.querySelector(".rail-card-heading");
        const grid=el.querySelector(fields);
        const label=grid.querySelector("label");
        const input=label.querySelector("input,select");
        const purpose=name==="transfer"?el.querySelector(":scope > .rail-transfer-purpose"):null; const first=name==="tickets"?el.querySelector(".rail-search-modes"):purpose?.getBoundingClientRect().height?purpose:grid;
        const box=e=>e.getBoundingClientRect();
        const css=e=>getComputedStyle(e);
        const m={theme, background:css(el).backgroundColor, heading:Math.round(box(first).top-box(heading).bottom),label:parseFloat(css(label).rowGap),row:parseFloat(css(grid).rowGap),columns:css(grid).gridTemplateColumns,overflow:el.scrollWidth-el.clientWidth};
        if(name==="transfer"){
          const advanced=el.querySelector(".rail-transfer-advanced"),options=el.querySelector(".rail-transfer-options"),actions=el.querySelector(".rail-transfer-actions");
          m.advanced=Math.round(box(advanced).top-box(grid).bottom);m.options=Math.round(box(options).top-box(advanced).bottom);m.checkboxColumns=css(options).gridTemplateColumns; m.actionPadding=parseFloat(css(actions).paddingTop);
          m.checkboxRows=new Set([...options.querySelectorAll("label")].map(option=>Math.round(box(option).top))).size; m.urbanHelp=options.textContent.includes("仅在查询时自动规划接驳");
        } else if(name==="position"){const opt=el.querySelector(".rail-position-options");m.options=Math.round(box(opt).top-box(grid).bottom);m.actionPadding=parseFloat(css(opt).paddingTop);}
        else {const help=el.querySelector(".rail-search-help");m.fieldStart=Math.round(box(grid).top-box(help).bottom);}
        return m;
      },{name,fields,dark});
      console.log(JSON.stringify({width,dark,name,...m}));
      if(process.env.RAIL_TEST_SCREENSHOT_DIR && [1440,390].includes(width)) await page.locator(card).screenshot({path:process.env.RAIL_TEST_SCREENSHOT_DIR+"/"+name+"-"+width+"-"+(dark?"dark":"light")+".png"});
      function verify(cond,msg){if(!cond)errors.push(width+" "+dark+" "+name+": "+msg);}
      verify(m.theme===(dark?"dark":"light"),"effective theme "+m.theme);
      verify(m.heading>=16&&m.heading<=20,"heading-to-first-control "+m.heading);
      verify(m.label===8,"label-to-input "+m.label);
      verify(m.row===14,"field row gap "+m.row);
      verify(m.overflow<=2,"card overflow "+m.overflow);
      if(name==="tickets")verify(m.fieldStart===14,"help-to-fields "+m.fieldStart);
      else {verify(m.options===18,"section separation "+m.options);verify(m.actionPadding===12,"divider padding "+m.actionPadding);}
      if(name==="transfer"){verify(m.advanced===18,"advanced separation "+m.advanced);verify(m.urbanHelp,"urban help retained");verify(m.checkboxRows===(width<=540?3:1),"actual checkbox rows "+m.checkboxRows);verify((width<=540?!m.checkboxColumns.startsWith("repeat(3"):m.checkboxColumns.startsWith("repeat(3")||m.checkboxColumns.split(" ").length===3),"checkbox columns "+m.checkboxColumns);}
    }
    await context.close();
  }
  assert.deepEqual(errors,[]);
} finally {await browser?.close();await server.close();}