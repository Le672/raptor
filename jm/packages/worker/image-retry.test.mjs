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
