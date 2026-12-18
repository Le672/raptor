import test from 'node:test';
import assert from 'node:assert/strict';
import * as theme from '../i18n/worker.mjs';

test('same UTC instant is daytime in Canada and nighttime in China', async () => {
  assert.equal(typeof theme.shellTheme, 'function', 'missing same-origin edge theme endpoint');
  const at = new Date('2026-12-18T15:00:00Z');
  const lookup = async (timezone) => {
    const request = new Request('https://speed.yukino.bond/api/yukino-shell/theme');
    Object.defineProperty(request, 'cf', {value: {timezone, city: 'private', latitude: 10}});
    const result = theme.shellTheme(request, at);
    assert.equal(result.status, 200);
    assert.match(result.headers.get('Cache-Control'), /no-store/);
    const body = await result.json();
    assert.deepEqual(Object.keys(body), ['theme']);
    return body.theme;
  };
  assert.equal(await lookup('America/Toronto'), 'light');
  assert.equal(await lookup('Asia/Shanghai'), 'dark');
  assert.equal(await lookup('invalid'), null);
});

test('theme endpoint leaves other routes alone and rejects writes', () => {
  assert.equal(typeof theme.shellTheme, 'function');
  assert.equal(theme.shellTheme(new Request('https://www.yukino.bond/api/auth/login')),null);
  assert.equal(theme.shellTheme(new Request('https://www.yukino.bond/api/yukino-shell/theme',{method:'POST'})).status,405);
});

test('automatic appearance switches at 07:00 and 19:00 local time', async () => {
  const {appearanceAt} = await import('../theme/appearance.mjs');
  for (const [hour, expected] of [['06:59','dark'],['07:00','light'],['18:59','light'],['19:00','dark']])
    assert.equal(appearanceAt('UTC',new Date('2026-12-18T'+hour+':00Z')),expected);
});

test('theme conversion never changes geometry or media URLs, and leaves semantic accents intact', async () => {
  const {transformThemeColors} = await import('../theme/postcss.mjs');
  const {default: postcss} = await import('postcss');
  const input = '.header{width:46px;color:#34465c;background:#fff url("/a#fff.svg");border:1px solid #dce6ef}.dot{background:#36b896}.map-tile{filter:none;fill:#36b896}';
  const result = await postcss([transformThemeColors()]).process(input,{from:undefined});
  assert.match(result.css,/width:46px/);
  assert.match(result.css,/light-dark\(#34465c,/);
  assert.match(result.css,/light-dark\(#fff,#[a-f0-9]+\) url\("\/a#fff\.svg"\)/);
  assert.match(result.css,/border:1px solid light-dark/);
  assert.match(result.css,/\.dot\{background:#36b896\}/);
  assert.match(result.css,/\.map-tile\{filter:none;fill:#36b896\}/);
});
