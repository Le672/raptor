import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('the Chinese entry point distinguishes preview and source downloads without hiding the accessible form', async () => {
  const page = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.match(page, /<title>视频链接解析 · Yukino<\/title>/);
  assert.match(page, /<h1 id="video-title">视频链接解析<\/h1>/);
  assert.match(page, /<label for="share-url">视频链接或分享文案<\/label>/);
  assert.match(page, /<form id="resolve"[^>]*>/);
  assert.match(page, /<strong>官方预览<\/strong>/);
  assert.match(page, /<strong>源站直链<\/strong>/);
  assert.doesNotMatch(page, /<h1[^>]*>VideoDL/);
});

test('submitting a Bilibili link directly starts exactly one lookup and reports route limits separately from playback', async () => {
  const elements = new Map();
  const handlers = new Map();
  function el(){
    return { children: [], textContent: '', append(v){this.children.push(v);},
      replaceChildren(...children){this.children=children;}, addEventListener(k,v){handlers.set(k,v);} };
  }
  const get=id=>{if(!elements.has(id))elements.set(id,el());return elements.get(id);};
  const urls=[];
  globalThis.document={getElementById:get,createElement:el};
  const realFetch=globalThis.fetch;
  globalThis.fetch=async(url,options)=>{
    urls.push(url);
    if(url==='/api/human-check')return Response.json({action:'video_resolve',enabled:false,required:false});
    assert.equal(JSON.parse(options.body).url,'https://www.bilibili.com/video/BV1VZ1UzoEct');
    return Response.json({reason:'visitor_cooldown',retryAfter:12,error:'generic'},{status:429});
  };
  try {
    await import('../public/app.mjs');
    get('share-url').value='https://www.bilibili.com/video/BV1VZ1UzoEct';
    await handlers.get('submit')({preventDefault(){}});
    assert.deepEqual(urls,['/api/human-check','/api/resolve']);
    assert.equal(get('kind').textContent,'直链查询暂缓');
    assert.match(get('message').textContent,/12 秒/);
    assert.equal(get('actions').children[0].textContent,'打开原站');
    assert.ok(get('actions').children.some(node=>node.textContent==='加载官方预览'));
  } finally { globalThis.fetch=realFetch;delete globalThis.document;}
});

test('displays video and audio as two distinct links, not a finished MP4',async()=>{
 const elements=new Map(),handlers=new Map();
 function node(){return {children:[],textContent:'',remove(){},
   append(v){this.children.push(v);},replaceChildren(...v){this.children=v;},
   addEventListener(k,v){handlers.set(k,v);}};}
 const get=id=>{if(!elements.has(id))elements.set(id,node());return elements.get(id);};
 const realFetch=globalThis.fetch;
 globalThis.document={getElementById:get,createElement:node};
 globalThis.fetch=async url=>url==='/api/human-check'?Response.json({action:'video_resolve',enabled:false,required:false}):url==='/api/resolve'?Response.json({id:'fake'},{status:202}):Response.json({
   state:'ready',formats:[
     {kind:'video',ext:'mp4',height:720,url:'https://x.bilivideo.com/video'},
     {kind:'audio',ext:'m4a',url:'https://x.bilivideo.com/audio'},
   ]});
 try {
   await import('../public/app.mjs?split-fixture');
   get('share-url').value='https://www.bilibili.com/video/BV1VZ1UzoEct';
   await handlers.get('submit')({preventDefault(){}});
   assert.equal(get('kind').textContent,'源站直链 · 音画分离');
   assert.match(get('message').textContent,/不是带声音的完整 MP4/);
   assert.ok(get('actions').children.some(e=>e.textContent==='仅视频 · 720p MP4 直链'));
   assert.ok(get('actions').children.some(e=>e.textContent==='仅音频 · M4A 直链'));
 } finally {globalThis.fetch=realFetch;delete globalThis.document;}
});

test('VideoDL uses the shared toolbox heading and workspaces instead of a separate hero',async()=>{
 const page=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
 const build=await readFile(new URL('../build.mjs',import.meta.url),'utf8');
 assert.match(page,/href="\/toolbox\.css"/);
 assert.match(build,/src\/styles\/toolbox\.css/);
 assert.match(page,/<main class="toolbox-page video-main">/);
 assert.match(page,/<header class="toolbox-heading">/);
 assert.match(page,/<section id="result" class="tool-workspace/);
 assert.match(page,/<details class="video-guide">/);
 assert.doesNotMatch(page,/class="hero-icon"|class="intro"/);
});

test('Commons lookup stays on its original service and returns an attribution link',async()=>{
 const nodes=new Map(),handlers=new Map();
 function node(){return {children:[],textContent:'',append(v){this.children.push(v);},
   replaceChildren(...v){this.children=v;},addEventListener(k,v){handlers.set(k,v);}};}
 const get=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);};
 const savedFetch=globalThis.fetch;
 globalThis.document={getElementById:get,createElement:node};
 globalThis.fetch=async(url,opts)=>{
   assert.equal(new URL(url).origin,'https://commons.wikimedia.org');
   assert.equal(opts.credentials,'omit');
   return Response.json({query:{pages:[{ns:6,imageinfo:[{
      url:'https://upload.wikimedia.org/wikipedia/commons/c/c0/Big_Buck_Bunny_4K.webm',mime:'video/webm',
      extmetadata:{License:{value:'cc-by-3.0'},LicenseUrl:{value:'https://creativecommons.org/licenses/by/3.0'}}
   }]}]}});
 };
 try{
   await import('../public/app.mjs?commons-fixture');
   get('share-url').value='https://commons.wikimedia.org/wiki/File:Big_Buck_Bunny_4K.webm';
   await handlers.get('submit')({preventDefault(){}});
   assert.equal(get('kind').textContent,'源站直链');
   assert.ok(get('actions').children.some(e=>e.textContent==='WEBM 原始文件'));
   assert.ok(get('actions').children.some(e=>e.textContent.startsWith('查看授权')));
 }finally{globalThis.fetch=savedFetch;delete globalThis.document;}
});
