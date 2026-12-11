import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('the Chinese entry point distinguishes preview and source downloads without hiding the accessible form', async () => {
  const page = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.match(page, /<title>视频链接解析 · Yukino<\/title>/);
  assert.match(page, /<h1 id="video-title">视频链接解析<\/h1>/);
  assert.match(page, /<label for="share-url">视频链接或分享文案<\/label>/);
  assert.match(page, /<form id="resolve">/);
  assert.match(page, /<strong>官方预览<\/strong>/);
  assert.match(page, /<strong>源站直链<\/strong>/);
  assert.doesNotMatch(page, /<h1[^>]*>VideoDL/);
});
