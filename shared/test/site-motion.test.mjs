import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {APPS} from '../pwa/sites.mjs';

const read = (p) => readFileSync(new URL('../../'+p,import.meta.url),'utf8');
test('interactive content uses restrained motion on the portal and separately deployed shells', () => {
  const css = read('src/styles/chrome-refresh.css');
  assert.match(css, /yukino-motion-content/);
  for (const selector of ['summary','[aria-pressed]','.toolbox-results','.rail-transfer-results','.source-switch-panel','.toast','#pasta-form','#result']) {
    assert.ok(css.includes(selector), selector);
  }
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?animation:\s*none/);
  assert.ok(read('src/components/TopNav.tsx').includes('chrome-refresh.css'));
  assert.ok(read('scripts/prepare-site-shell.mjs').includes('chrome-refresh.css'));
  for (const name of ['deploy-jm','deploy-mail','deploy-pixiv','deploy-readers','deploy-content-ui','deploy-speed-edge','deploy-videodl']) {
    assert.ok(read('.github/workflows/'+name+'.yml').includes('src/styles/chrome-refresh.css'), name);
  }
  assert.equal(APPS.length,28); // VideoDL uses the shared shell but is not a PWA.
  assert.ok(read('videodl/build.mjs').includes('prepareSiteShell'));
});
test('installed app controls and standalone game dialogs have their own reduced-motion guard', () => {
  const css = read('shared/pwa/client.js');
  assert.match(css,/dialog\[open\]\{animation:yukino-pwa-in/);
  assert.match(css,/@media\(prefers-reduced-motion:reduce\)[^\n]+animation:none/);
  for(const game of ['age-of-nations','fog-harbor-files']){
    const stylesheet=read('games/'+game+'/src/style.css');
    assert.match(stylesheet,/yukino-game-in/);
    assert.match(stylesheet,/@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*animation:\s*none/);
  }
});
