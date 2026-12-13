import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,createCipheriv} from 'node:crypto';
import {build} from 'esbuild';
import {Miniflare} from 'miniflare';

const compiled=await build({stdin:{contents:`
import worker from './jm/packages/worker/src/index.ts';
export default {async fetch(request,env){
  const path=new URL(request.url).pathname;
  const route=env.TEST_MODE==='metadata'?'chapters/12345':env.TEST_MODE==='session'||path==='/warm'?'search?q=fixture':'covers/12345';
  const task=worker.fetch(new Request('https://example.com/v1/'+route),{});
  if(path==='/abandon'){void task.catch(()=>{});await new Promise(r=>setTimeout(r,80));return new Response('ended',{status:202});}
  return Promise.race([task,new Promise(r=>setTimeout(()=>r(new Response('reused abandoned work',{status:504})),2000))]);
}};`,resolveDir:process.cwd(),loader:'ts'},nodePaths:process.env.JM_TEST_DEPENDENCIES?[process.env.JM_TEST_DEPENDENCIES]:[],bundle:true,platform:'browser',format:'esm',write:false});

function encrypted(value,secret){
  const key=Buffer.from(createHash('md5').update(secret).digest('hex'));
  const cipher=createCipheriv('aes-256-ecb',key,null);
  return Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]).toString('base64');
}
for(const mode of ['session','image-origins'])test(`JM retry owns its work after an abandoned ${mode} request`,async()=>{
  let settings=0,directories=0;
  const runtime=new Miniflare({modules:true,script:compiled.outputFiles[0].text,compatibilityDate:'2026-01-01',bindings:{TEST_MODE:mode},outboundService:async request=>{
    const url=new URL(request.url);
    if(url.pathname.endsWith('.txt')){
      directories++;
      if(mode==='image-origins'&&directories===2)await new Promise(r=>setTimeout(r,5000));
      return new Response(encrypted({Server:['api.example.com','backup.example.com']},'diosfjckwpqpdfjkvnqQjsik'));
    }
    if(url.pathname==='/setting'){
      settings++;
      if(mode==='session'&&settings===1)await new Promise(r=>setTimeout(r,5000));
    }
    if(url.hostname==='images.example.com')return new Response('unavailable',{status:404});
    if(url.hostname==='images-backup.example.com')return new Response(new Uint8Array([255,216,255]),{headers:{'content-type':'image/jpeg'}});
    const timestamp=request.headers.get('tokenparam')?.split(',')[0];
    const value=url.pathname==='/setting'?{version:'2.0.16',img_host:url.hostname==='backup.example.com'?'images-backup.example.com':'images.example.com'}:{content:[{id:'12345',name:'Fixture',author:'Test'}],total:1};
    return Response.json({data:encrypted(value,`${timestamp}185Hcomic3PAPP7R`)});
  }});
  try{
    if(mode==='image-origins')assert.equal((await runtime.dispatchFetch('https://example.com/warm')).status,200);
    assert.equal((await runtime.dispatchFetch('https://example.com/abandon')).status,202);
    const response=await runtime.dispatchFetch('https://example.com/retry');
    const body=await response.arrayBuffer();
    assert.equal(response.status,200,new TextDecoder().decode(body));
    if(mode==='session')assert.equal(JSON.parse(new TextDecoder().decode(body)).items.length,1);
    else assert.equal(response.headers.get('content-type'),'image/jpeg');
    const completedSettings=settings,completedDirectories=directories;
    assert.equal((await runtime.dispatchFetch('https://example.com/reuse')).status,200);
    assert.equal(settings,completedSettings,'completed session and image hosts should remain reusable');
    assert.equal(directories,completedDirectories,'completed discovery should remain reusable');
  }finally{await runtime.dispose();}
});

for(const recover of [true,false])test(`JM metadata failover ${recover?'recovers with matching chapter session':'stops after two published hosts'}`,async()=>{
  const attempts=[];
  let views=0;
  const runtime=new Miniflare({modules:true,script:compiled.outputFiles[0].text,compatibilityDate:'2026-01-01',bindings:{TEST_MODE:'metadata'},outboundService:async request=>{
    const url=new URL(request.url);
    if(url.pathname.endsWith('.txt'))return new Response(encrypted({Server:['api.example.com','backup.example.com','unused.example.com']},'diosfjckwpqpdfjkvnqQjsik'));
    if(url.pathname==='/chapter'){
      attempts.push(url.hostname);
      if(url.hostname==='api.example.com'||!recover)return new Response('unavailable',{status:500});
    }
    if(url.pathname==='/chapter_view_template'){
      views++;
      assert.equal(url.hostname,'backup.example.com');
      assert.equal(request.headers.get('cookie'),'fixture=backup.example.com');
      return new Response('var scramble_id = 220980;');
    }
    const timestamp=request.headers.get('tokenparam')?.split(',')[0];
    const data=url.pathname==='/setting'?{version:'2.0.16',img_host:'images.example.com'}:{name:'Fixture',images:['00001.webp']};
    return Response.json({data:encrypted(data,`${timestamp}185Hcomic3PAPP7R`)},{headers:{'set-cookie':`fixture=${url.hostname}; Path=/`}});
  }});
  try{
    const response=await runtime.dispatchFetch('https://example.com/chapter');
    const body=await response.json();
    assert.equal(response.status,recover?200:502,JSON.stringify(body));
    assert.deepEqual(attempts,['api.example.com','backup.example.com']);
    assert.equal(views,recover?1:0);
    if(recover){assert.equal(body.images.length,1);assert.equal(body.scramble,220980);}
  }finally{await runtime.dispose();}
});
