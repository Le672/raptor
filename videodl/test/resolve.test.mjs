import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseVideo,archiveLinks} from '../public/resolve.mjs';
import worker from '../worker.mjs';

test('recognizes a URL in a share message and produces only official embed origins',()=>{
  assert.equal(parseVideo('复制 https://youtu.be/dQw4w9WgXcQ?si=tracking 打开').embed,'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
  assert.match(parseVideo('https://www.bilibili.com/video/BV1xx411c7mD/?p=2').embed,/player\.bilibili\.com.*page=2/);
  assert.match(parseVideo('https://www.tiktok.com/@scout2015/video/6718335390845095173').embed,/tiktok\.com\/player\/v1/);
  assert.match(parseVideo('https://vimeo.com/123456').embed,/player\.vimeo\.com\/video\/123456/);
  assert.equal(parseVideo('https://v.douyin.com/ABCD/').kind,'link');
  assert.equal(parseVideo('https://www.netflix.com/watch/80057281').kind,'link');
});
test('rejects disguised URLs and keeps approved direct files on the original host',()=>{
  for(const url of ['javascript:alert(1)','https://youtube.com.evil.invalid/watch?v=dQw4w9WgXcQ','https://www.youtube.com@127.0.0.1/','https://[::1]/x.mp4','https://www.youtube.com:444/watch?v=dQw4w9WgXcQ']) assert.throws(()=>parseVideo(url));
  const source='https://upload.wikimedia.org/wikipedia/commons/a/a2/Video.webm';
  assert.equal(parseVideo(source).direct,source);
});
test('archives provide only public licensed complete media links, not private files or manifests',()=>{
 const files=[{name:'Movie 1.mp4'},{name:'audio.mp3'},{name:'list.m3u8'},{name:'hidden.mp4',private:'true'},{name:'../remote.mp4'}];
 const metadata={mediatype:'movies',licenseurl:'https://creativecommons.org/licenses/by/4.0/'};
 assert.deepEqual(archiveLinks('sample',{metadata,files}),[{name:'Movie 1.mp4',url:'https://archive.org/download/sample/Movie%201.mp4'}]);
 assert.deepEqual(archiveLinks('sample',{metadata:{mediatype:'movies'},files}),[]);
});
test('worker exposes health and metadata, never a media relay',async()=>{
 const request=path=>new Request('https://videodl.yukino.bond'+path);
 const env={ASSETS:{fetch:async()=>new Response('static')},FETCH:async url=>{
   assert.equal(url,'https://archive.org/metadata/sample');return Response.json({metadata:{mediatype:'movies',licenseurl:'https://creativecommons.org/publicdomain/mark/1.0/'},files:[{name:'movie.mp4'}]});
 }};
 assert.equal((await worker.fetch(request('/api/health'),env)).status,200);
 assert.equal((await worker.fetch(request('/api/archive?id=..'),env)).status,400);
 assert.equal((await worker.fetch(request('/api/proxy?url=https://example.org'),env)).status,404);
 const a=await worker.fetch(request('/api/archive?id=sample'),env);
 assert.equal(a.headers.get('Cache-Control'),'no-store');
 assert.deepEqual((await a.json()).files,[{name:'movie.mp4',url:'https://archive.org/download/sample/movie.mp4'}]);
});
test('Commons file pages resolve through the anonymous imageinfo API to openly licensed source files only',async()=>{
 const {publicCommonsFile}=await import('../public/resolve.mjs');
 const input='https://commons.wikimedia.org/wiki/File:Big_Buck_Bunny_4K.webm';
 const parsed=parseVideo(input);
 assert.equal(parsed.kind,'commons');
 assert.equal(parseVideo('https://commons.wikimedia.org/wiki/File:Not_a_video.png').kind,'link');
 const url='https://upload.wikimedia.org/wikipedia/commons/c/c0/Big_Buck_Bunny_4K.webm';
 const record={url:url+'?utm_source=commons',mime:'video/webm',extmetadata:{
   License:{value:'cc-by-3.0'},LicenseUrl:{value:'https://creativecommons.org/licenses/by/3.0'}
 }};
 const request=(entry)=>async(address,options)=>{
   const path=new URL(address);
   assert.equal(path.origin,'https://commons.wikimedia.org');
   assert.equal(path.searchParams.get('titles'),'File:Big_Buck_Bunny_4K.webm');
   assert.equal(path.searchParams.get('origin'),'*');
   assert.equal(options.credentials,'omit');
   return Response.json({query:{pages:[{ns:6,imageinfo:[entry]}]}});
 };
 assert.equal((await publicCommonsFile(parsed.title,undefined,request(record))).url,url);
 assert.equal(await publicCommonsFile(parsed.title,undefined,request({...record,url:url.replace('upload.wikimedia.org','other.invalid')})),null);
 assert.equal(await publicCommonsFile(parsed.title,undefined,request({...record,mime:'text/html'})),null);
 assert.equal(await publicCommonsFile(parsed.title,undefined,request({...record,extmetadata:{License:{value:'unknown'}}})),null);
});

test('Archive fallback uses the Workers-compatible redirect mode and rejects upstream redirects', async () => {
  const calls=[];
  const env={FETCH:async (url,init)=>{
    calls.push([url,init.redirect]);
    return new Response(null,{status:302,headers:{Location:'https://elsewhere.invalid'}});
  }};
  const result=await worker.fetch(new Request('https://videodl.yukino.bond/api/archive?id=sample'),env);
  assert.equal(result.status,502);
  assert.deepEqual(calls,[['https://archive.org/metadata/sample','manual']]);
});
