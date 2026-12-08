import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = await import(process.env.PWA_PLAYWRIGHT_MODULE ||
  pathToFileURL(resolve('.wrangler/pwa-check/node_modules/playwright/index.mjs')).href);
const base = process.env.PORTAL_LAYOUT_BASE || 'http://127.0.0.1:5173';
const browser = await chromium.launch({
  ...(process.env.PWA_BROWSER_CHANNEL ? { channel: process.env.PWA_BROWSER_CHANNEL } : {}),
  headless: true,
});
const failures = [];
try {
  for (const [path, heading, card] of [
    ['/links', '快速导航', 'h2:has-text("YUKINO 在线服务")'],
    ['/friends', '友情链接', 'h3:has-text("阮一峰")'],
  ]) {
    const page = await browser.newPage();
    try {
      await page.goto(new URL(path, base).href, { waitUntil: 'domcontentloaded' });
      await page.getByRole('heading', { name: heading, exact: true }).waitFor();
      for (const width of [320, 390, 640, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const actual = await page.locator(card).evaluate(element => {
          const container = element.closest('.portal-card');
          return {
            viewport: document.documentElement.clientWidth,
            scroll: document.documentElement.scrollWidth,
            card: container.getBoundingClientRect().right,
          };
        });
        try {
          assert.ok(actual.scroll <= actual.viewport + 1, 'horizontal page scroll');
          assert.ok(actual.card <= actual.viewport, 'card is clipped by the viewport');
        } catch (error) {
          failures.push(`${path} @ ${width}px: ${error.message} ${JSON.stringify(actual)}`);
        }
      }
      if (path === '/links') {
        await page.setViewportSize({ width: 320, height: 720 });
        const favorite = page.getByRole('button', { name: '收藏 临时传送门', exact: true });
        assert.ok(await favorite.evaluate(button =>
          button.getBoundingClientRect().right <= document.documentElement.clientWidth),
        'Favorite control must be visible without horizontal scrolling');
        await favorite.click();
        await page.getByRole('button', { name: '取消收藏 临时传送门', exact: true }).waitFor();
      }
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
assert.equal(failures.length, 0, failures.join('\n'));
console.log('Portal cards fit all six viewport widths; link favorites remain usable.');
