import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./verify-pixiv-live.mjs', import.meta.url));

function run(scenario) {
  const mock = `
    const calls = [];
    let initialAssetRequested = false;
    const base = 'https://pixiv.example';
    const html = (asset) => '<html><title>Pixiv 画廊</title><script src="' + asset + '"></script><link href="/assets/style.css"></html>';
    const fixture = (body, status, type, headers = {}) =>
      new Response(body, { status, headers: { 'Content-Type': type, ...headers } });
    globalThis.fetch = async (input) => {
      const url = new URL(input);
      if (url.origin !== base) throw new Error('Unexpected network call: ' + url);
      calls.push(url.pathname);
      if (url.pathname === '/') {
        const fresh = ${JSON.stringify(scenario)} === 'healthy' || (${JSON.stringify(scenario)} === 'recover' && initialAssetRequested);
        return fixture(html(fresh ? '/assets/new.js' : '/assets/initial.js'), 200, 'text/html');
      }
      if (url.pathname === '/assets/initial.js') {
        initialAssetRequested = true;
        if (${JSON.stringify(scenario)} === 'protected') return fixture('challenge', 403, 'text/html', { 'cf-mitigated': 'challenge' });
        if (${JSON.stringify(scenario)} === 'limited') return fixture('limited', 429, 'text/html', { 'Retry-After': '120' });
        if (${JSON.stringify(scenario)} === 'wrong-mime') return fixture('html', 200, 'text/html');
        return fixture('missing', 404, 'text/plain');
      }
      if (url.pathname === '/assets/new.js') return fixture('export {};', 200, 'text/javascript');
      if (url.pathname === '/assets/style.css') return fixture('body{}', 200, 'text/css');
      if (url.pathname === '/api/image') return fixture('rejected', 400, 'application/json');
      return fixture(html('/assets/new.js'), 200, 'text/html');
    };
    process.on('exit', () => console.log('SMOKE_CALLS=' + JSON.stringify(calls)));
  `;
  const result = spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(mock), script], {
    encoding: 'utf8', timeout: 18000,
    env: { ...process.env, PIXIV_BASE_URL: 'https://pixiv.example', PIXIV_VERIFY_UI_ONLY: '1' },
  });
  assert.ifError(result.error);
  const calls = JSON.parse(result.stdout.match(/SMOKE_CALLS=(.+)/)?.[1] || '[]');
  return { ...result, calls, log: result.stdout + result.stderr };
}

test('rechecks a fresh document and every referenced asset once after propagation delay', () => {
  const result = run('recover');
  assert.equal(result.status, 0, result.log);
  assert.deepEqual(result.calls.slice(0, 5), ['/', '/assets/initial.js', '/', '/assets/new.js', '/assets/style.css']);
  assert.equal(result.calls.filter(x => x === '/').length, 2);
  assert.ok(result.calls.includes('/settings'));
  assert.ok(result.calls.includes('/api/image'));
});

test('already coherent deployment verifies each document and asset only once', () => {
  const result = run('healthy');
  assert.equal(result.status, 0, result.log);
  assert.deepEqual(result.calls.slice(0, 3), ['/', '/assets/new.js', '/assets/style.css']);
  assert.equal(result.calls.filter(x => x === '/').length, 1);
});

test('persistent absent application asset fails with concrete URL, HTTP status and MIME type', () => {
  const result = run('missing');
  assert.notEqual(result.status, 0);
  assert.deepEqual(result.calls, ['/', '/assets/initial.js', '/', '/assets/initial.js']);
  assert.match(result.log, /https:\/\/pixiv\.example\/assets\/initial\.js.*HTTP 404.*text\/plain/);
});

test('HTML SPA fallback is not accepted as Javascript', () => {
  const result = run('wrong-mime');
  assert.notEqual(result.status, 0);
  assert.deepEqual(result.calls, ['/', '/assets/initial.js', '/', '/assets/initial.js']);
  assert.match(result.log, /https:\/\/pixiv\.example\/assets\/initial\.js.*HTTP 200.*text\/html/);
});

test('Cloudflare challenge or rate limit aborts immediately, no attempts to evade', () => {
  for (const [scenario, expected] of [['protected', 403], ['limited', 429]]) {
    const result = run(scenario);
    assert.notEqual(result.status, 0);
    assert.deepEqual(result.calls, ['/', '/assets/initial.js']);
    assert.match(result.log, new RegExp('https://pixiv\\.example/assets/initial\\.js.*HTTP ' + expected + '.*text/html'));
  }
});
