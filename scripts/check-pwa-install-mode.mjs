import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { APPS } from '../shared/pwa/sites.mjs';
import { preparePwa } from './prepare-pwa.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');

const sandbox = await mkdtemp(resolve(tmpdir(), 'yukino-install-mode-'));
const dirs = new Map();
const browser = await chromium.launch();
try {
  for (const id of new Set(APPS.map(a => a.group === 'portal' ? 'portal' : a.id))) {
    const directory = await mkdtemp(resolve(sandbox, 'app-'));
    await writeFile(resolve(directory, 'index.html'), '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head><body></body></html>');
    dirs.set(id, { directory, build: await preparePwa(directory, id) });
  }
  for (const mode of ['browser', 'ios-standalone', 'desktop-standalone']) {
    const context = await browser.newContext({ viewport: { width: mode === 'desktop-standalone' ? 1280 : 390, height: 850 }, serviceWorkers: 'block' });
    await context.addInitScript(mode => {
      if (mode === 'ios-standalone') Object.defineProperty(navigator, 'standalone', { value: true });
      if (mode === 'desktop-standalone') {
        const match = window.matchMedia.bind(window);
        window.matchMedia = q => q === '(display-mode: standalone)' ? Object.assign(new EventTarget(), { matches: true, media: q }) : match(q);
      }
    }, mode);
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      const id = url.hostname.startsWith('yukino.bond') ? 'www' : url.hostname.split('.')[0];
      const app = APPS.find(app => app.id === id);
      if (!app) return route.fulfill({ status: 404 });
      const fixture = dirs.get(app.group === 'portal' ? 'portal' : app.id).directory;
      const reader = process.env.PWA_READER_BUILDS === '1' && (id === 'ln' || id === 'novel');
      const directory = reader ? resolve(id === 'ln' ? 'ln/dist' : 'fiction/dist') : fixture;
      if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 401, json: {} });
      const contentType = url.pathname.endsWith('.js') ? 'text/javascript; charset=utf-8' : url.pathname.endsWith('.css') ? 'text/css' : url.pathname === '/' || url.pathname === '/install' ? 'text/html; charset=utf-8' : 'application/octet-stream';
      try { return route.fulfill({ body: await readFile(resolve(directory, '.' + (url.pathname === '/' || (reader && url.pathname === '/install') ? '/index.html' : url.pathname))), contentType }); }
      catch { return route.fulfill({ status: 404 }); }
    });
    const page = await context.newPage();
    const hosts = APPS.map(a => a.host).concat('yukino.bond');
    for (const host of process.env.PWA_SAMPLE === '1' ? ['cr.yukino.bond'] : hosts) {
      await page.goto('https://' + host + '/', { waitUntil: 'load' });
      const standalone = mode !== 'browser';
      if (process.env.PWA_READER_BUILDS === '1' && (host === 'ln.yukino.bond' || host === 'novel.yukino.bond')) {
        const link = page.locator('.install-control');
        await link.waitFor();
        assert.match(await link.getAttribute('aria-label'), standalone ? /^应用与更新$/ : /^安装/);
        await link.click();
        const name = standalone ? '应用与更新' : /随身的.*书房/;
        await page.getByRole('heading', { level: 1, name }).waitFor();
        assert.equal(await page.locator('.platform-tabs').isVisible(), !standalone, host + ' native reader install instructions');
        continue;
      }
      const launcher = page.locator('#yukino-install-app .launcher');
      assert.equal(await launcher.getAttribute('aria-label'), standalone ? '应用与更新' : '安装与应用', host + ' ' + mode);
      assert.equal(await page.locator('html').evaluate(el => el.classList.contains('yukino-app-window')), standalone, host + ' mode detection');
      await launcher.click();
      const dialog = page.getByRole('dialog', { name: standalone ? '应用与更新' : '安装与应用' });
      await dialog.waitFor();
      assert.equal(await dialog.locator('ol').isVisible(), !standalone, host + ' install instructions');
      assert.equal(await dialog.getByRole('button', { name: '安装应用', exact: true }).count(), 0, host + ' no unsolicited browser install prompt');
      await dialog.getByRole('button', { name: standalone ? '关闭应用窗口' : '关闭安装窗口' }).click();
    }
    console.log(mode, 'launcher and dialog verified for', process.env.PWA_SAMPLE === '1' ? 1 : hosts.length, 'origins');
    await context.close();
  }
} finally { await browser.close(); await rm(sandbox, { recursive: true, force: true }); }
