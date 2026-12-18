import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { siteNavigation } from '../shell/navigation.mjs';
import { APPS } from '../pwa/sites.mjs';
import { makeResponsiveEntries } from '../../scripts/responsive-entrypoints.mjs';

const read = path => readFileSync(new URL('../../'+path,import.meta.url),'utf8');
test('one shared theme reaches both the portal and bundled independent shells',()=>{
 assert.match(read('src/main.tsx'), /shared\/shell\/design\.css/);
 assert.match(read('scripts/prepare-site-shell.mjs'), /shared\/shell\/design\.css/);
 assert.match(read('shared/shell/design.css'), /--yk-accent:\s*#[0-9a-f]{6}/);
 assert.match(read('shared/shell/design.css'), /:focus-visible/);
});
test('all active applications, standalone feature entrypoints, and guest gates enter the live check',()=>{
 const entries=makeResponsiveEntries(['test-tool']);
 assert.equal(new Set(entries.map(entry=>entry.url)).size,entries.length);
 for(const app of APPS)assert.ok(entries.some(entry=>entry.url===`https://${app.host}/`),app.host);
 for(const url of ['https://yukino.bond/','https://cr.yukino.bond/ticket','https://user.yukino.bond/admin',
  'https://www.yukino.bond/admin/posts','https://www.yukino.bond/admin/box','https://www.yukino.bond/register',
  'https://novel.yukino.bond/history','https://speed.yukino.bond/','https://videodl.yukino.bond/','https://tools.yukino.bond/?tool=test-tool'])
   assert.ok(entries.find(entry=>entry.url===url),url);
 assert.ok(siteNavigation.some(entry=>entry.href==='https://videodl.yukino.bond/'));
});
test('hosted readers and media avoid repeating portal brand and account chrome',()=>{
 const css=read('shared/shell/independent.css');
 assert.match(css,/\.yukino-independent[^\n]+#root[^\n]+\.jm-mobile-brand/);
 assert.match(css,/\.yukino-independent\[data-yukino-site=cinema\][^\n]+\.account-control/);
 assert.match(css,/\.yukino-independent\[data-yukino-site=comic\][^\n]+\.account-control/);
});
