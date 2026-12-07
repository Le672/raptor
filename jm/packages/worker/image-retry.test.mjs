import { test } from 'node:test';
import assert from 'node:assert/strict';
import CryptoJS from 'crypto-js';
import worker from './src/index.ts';

test('cover recovers from a transient upstream 403', async () => {
  const originalFetch = globalThis.fetch;
  let imageCalls = 0;
  globalThis.fetch = async (url, options) => {
    if (new URL(url).pathname === '/setting') {
      const timestamp = options.headers.get('tokenparam').split(',')[0];
      const key = CryptoJS.MD5(`${timestamp}185Hcomic3PAPP7R`).toString();
      const data = CryptoJS.AES.encrypt(JSON.stringify({version:'2.0.16',img_host:'images.example.com'}), CryptoJS.enc.Utf8.parse(key), {mode:CryptoJS.mode.ECB,padding:CryptoJS.pad.Pkcs7}).toString();
      return Response.json({data});
    }
    imageCalls++;
    return imageCalls === 1 ? new Response('denied', {status:403}) : new Response(new Uint8Array([255,216,255]), {headers:{'content-type':'image/jpeg'}});
  };
  try {
    const response = await worker.fetch(new Request('https://test.example/v1/covers/1495494'), {JM_API_DOMAIN:'api.example.com'});
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'image/jpeg');
    assert.equal(imageCalls, 2);
  } finally { globalThis.fetch = originalFetch; }
});

test('empty chapter switches to another published API host', async () => {
  const originalFetch = globalThis.fetch;
  let chapters = 0;
  const encrypt = (value, key) => CryptoJS.AES.encrypt(JSON.stringify(value), CryptoJS.enc.Utf8.parse(CryptoJS.MD5(key).toString()), {mode:CryptoJS.mode.ECB,padding:CryptoJS.pad.Pkcs7}).toString();
  globalThis.fetch = async (url, options) => {
    const path = new URL(url).pathname;
    if (path.endsWith('.txt')) return new Response(encrypt({Server:['backup.example.com']}, 'diosfjckwpqpdfjkvnqQjsik'));
    if (path === '/chapter_view_template') return new Response('var scramble_id = 220980;');
    const timestamp = options.headers.get('tokenparam').split(',')[0];
    const value = path === '/setting' ? {version:'2.0.16',img_host:'images.example.com'} : {name:'Example',images:++chapters === 1 ? [] : ['00001.webp']};
    return Response.json({data:encrypt(value, `${timestamp}185Hcomic3PAPP7R`)});
  };
  try {
    const response = await worker.fetch(new Request('https://test.example/v1/chapters/1363528'), {});
    assert.equal(response.status, 200);
    assert.equal((await response.json()).images.length, 1);
    assert.equal(chapters, 2);
  } finally { globalThis.fetch = originalFetch; }
});

test('an empty upstream chapter is unavailable, not a successful zero-page chapter', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, options) => {
    const timestamp = options.headers.get('tokenparam').split(',')[0];
    const key = CryptoJS.MD5(`${timestamp}185Hcomic3PAPP7R`).toString();
    const data = CryptoJS.AES.encrypt(JSON.stringify({name:'Example',images:[]}), CryptoJS.enc.Utf8.parse(key), {mode:CryptoJS.mode.ECB,padding:CryptoJS.pad.Pkcs7}).toString();
    return Response.json({data});
  };
  try {
    const response = await worker.fetch(new Request('https://test.example/v1/chapters/1363528'), {JM_API_DOMAIN:'api.example.com'});
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal((await response.json()).code, 'CHAPTER_UNAVAILABLE');
  } finally { globalThis.fetch = originalFetch; }
});
