import test from 'node:test';
import assert from 'node:assert/strict';
import {localePath,localizedHref,splitLocalePath} from '../i18n/routes.mjs';
import {localeRequest,localizedWorker,shellAccount} from '../i18n/worker.mjs';
import {canonicalPageUrl} from '../../speed/src/site-routing.mjs';

test('all languages replace a single prefix and retain query/hash across domains',()=>{
  for(const [language,prefix]of [['zh','cn'],['en','en'],['ja','jp']]){
    assert.equal(localePath('/en/book/8',language),`/${prefix}/book/8`);
    assert.equal(localizedHref('https://ln.yukino.bond/en/book/8?q=a%2Fb#read',language),`https://ln.yukino.bond/${prefix}/book/8?q=a%2Fb#read`);
    assert.equal(canonicalPageUrl(`https://www.yukino.bond/${prefix}/novel/book/8?q=x#top`),`https://novel.yukino.bond/${prefix}/book/8?q=x#top`);
  }
  assert.equal(localePath('/jp/book/8','original'),'/book/8');
  assert.equal(splitLocalePath('/english').language,null);
});
test('API, binaries, callback endpoints and external links never gain a language prefix',()=>{
  for(const path of ['/api/auth/me','/v1/models','/assets/app.js','/yukino-shell/avatar.png','/lab/api/radar','/lab/hook/a','/lab/static/app','/lab/s/a','/attachments/42','/raw/42','/download/42','/upload','/favicon.ico']){
    const url='https://tools.yukino.bond'+path;
    assert.equal(localizedHref(url,'en'),url);
    assert.equal(localeRequest(new Request(url,{headers:{Cookie:'yukino_language=en'}})).request?.url,url);
  }
  for(const url of ['https://example.com/book','https://yukino.bond.evil.test/','mailto:a@example.test'])assert.equal(localizedHref(url,'en'),url);
});
test('explicit URL beats cookie, exact locale roots redirect once, and cookie redirects are private',()=>{
  const route=localeRequest(new Request('https://ln.yukino.bond/jp/book/8?q=x',{headers:{Cookie:'yukino_language=en'}}));
  assert.equal(route.language,'ja');assert.equal(route.request.url,'https://ln.yukino.bond/book/8?q=x');
  const root=localeRequest(new Request('https://ln.yukino.bond/en?q=x')).response;
  assert.equal(root.status,308);assert.equal(root.headers.get('Location'),'/en/?q=x');
  const saved=localeRequest(new Request('https://ln.yukino.bond/book/8?q=x',{headers:{Cookie:'yukino_language=zh'}})).response;
  assert.equal(saved.status,302);assert.equal(saved.headers.get('Location'),'https://ln.yukino.bond/cn/book/8?q=x');
  assert.match(saved.headers.get('Cache-Control'),/private, no-store/);assert.equal(saved.headers.get('Vary'),'Cookie');
  assert.equal(localeRequest(new Request('https://ln.yukino.bond/en/api/auth/me')).response.status,404);
});
test('worker wrapping preserves event handlers and forwards original API method, headers and body',async()=>{
  const scheduled=()=>{},email=()=>{};
  const worker=localizedWorker({scheduled,email,async fetch(request){return Response.json({url:request.url,method:request.method,authorization:request.headers.get('Authorization'),body:await request.text()});}});
  assert.equal(worker.scheduled,scheduled);assert.equal(worker.email,email);
  const value=await(await worker.fetch(new Request('https://www.yukino.bond/api/save',{method:'POST',headers:{Cookie:'yukino_language=en',Authorization:'Bearer fixture'},body:'unchanged'}))).json();
  assert.deepEqual(value,{url:'https://www.yukino.bond/api/save',method:'POST',authorization:'Bearer fixture',body:'unchanged'});
});
test('common account view forwards only the shared cookie and returns only the name and role',async()=>{
  let calls=0;
  const get=async request=>{calls++;assert.equal(request.redirect,'manual');assert.equal(request.url,'https://www.yukino.bond/api/auth/me');assert.equal(request.headers.get('Cookie'),'__Secure-yukino_session=fixture');assert.equal(request.headers.get('Authorization'),null);return Response.json({user:{id:1,email:'private@example.test',name:'admin',role:'admin'},token:'never-return'});};
  const url='https://ln.yukino.bond/api/yukino-shell/account';
  for(const cookie of ['', '__Secure-yukino_session=a; __Secure-yukino_session=b'])assert.deepEqual(await(await shellAccount(new Request(url,{headers:{Cookie:cookie}}),get)).json(),{user:null});
  assert.equal(calls,0);
  const response=await shellAccount(new Request(url,{headers:{Cookie:'other=private; __Secure-yukino_session=fixture',Authorization:'Bearer unused'}}),get);
  assert.deepEqual(await response.json(),{user:{name:'admin',role:'admin'}});assert.equal(calls,1);
  assert.match(response.headers.get('Cache-Control'),/no-store/);assert.equal(response.headers.get('Access-Control-Allow-Origin'),null);
  assert.equal((await shellAccount(new Request(url,{method:'POST'}),get)).status,405);
  assert.deepEqual(await(await shellAccount(new Request(url,{headers:{Cookie:'__Secure-yukino_session=fixture'}}),async()=>new Response(null,{status:401}))).json(),{user:null});
});

test('account lookup does not follow redirects or report a challenge as guest',async()=>{
 const request=new Request('https://ln.yukino.bond/api/yukino-shell/account',{headers:{Cookie:'__Secure-yukino_session=fixture'}});
 for(const result of [
   new Response(null,{status:302,headers:{Location:'https://example.test/wrong'}}),
   new Response(null,{status:403,headers:{'cf-mitigated':'challenge'}}),
 ]){
   let calls=0;
   const response=await shellAccount(request,async subrequest=>{calls++;assert.equal(subrequest.redirect,'manual');return result;});
   assert.deepEqual(await response.json(),{user:null,unavailable:true});assert.equal(calls,1);
 }
});
