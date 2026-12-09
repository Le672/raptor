import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { existsSync, statSync } from "node:fs";
import { extname, resolve, sep } from "node:path";

const { chromium, webkit, devices } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : "playwright");
const base = process.env.CR_PREVIEW_URL || "http://127.0.0.1:4318";
const buildDir = process.env.CR_BUILD_DIR ? resolve(process.env.CR_BUILD_DIR) : null;
const live = process.env.CR_LIVE === "1";
const standalone = process.env.CR_INSTALLED === "1";
const transferOnly = process.env.CR_TRANSFER_ONLY === "1";
const origin = "https://cr.yukino.bond";
const routes = [
  ["/ticket", ".rail-form"],
  ["/transfer", ".rail-transfer-form"],
  ["/live", ".rail-position-form"],
  ["/arrivalinfo", ".station-board-section"],
  ["/national", ".rail-national"],
];

const engine = process.env.CR_BROWSER === "webkit" ? webkit : chromium;
const browser = await engine.launch();
try {
  for (const width of (process.env.CR_WIDTHS ? process.env.CR_WIDTHS.split(",").map(Number) : [320, 390, 430, 768, 1280])) {
    const mobile = width <= 430;
    const page = await browser.newPage({
      ...(mobile ? devices["iPhone 13"] : {}),
      viewport: { width, height: mobile ? 844 : 900 },
    });
    if (standalone) await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
    if (!live) await page.context().route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.hostname === "status.yukino.bond" && url.pathname === "/api/status") return route.fulfill({ json: { checkedAt: new Date().toISOString(), services: [{ name: "示例服务与存储", state: "error" }] }, headers: { "Access-Control-Allow-Origin": "*" } });
      if (url.origin !== origin) return route.fulfill({ status: 200, body: "new tab" });
      if (route.request().resourceType() === "image") return route.fulfill({ status: 204 });
      if (url.pathname.startsWith("/api/")) {
        if (url.pathname === "/api/auth/me") return route.fulfill({ status: 401, json: { error: "not logged in" } });
        return route.fulfill({ json: { stations: [{ code: "IZQ", name: "广州南" }], trains: [], rows: [] } });
      }
      if (buildDir) {
        const file = resolve(buildDir, "." + url.pathname);
        if (!file.startsWith(buildDir + sep) && file !== buildDir) return route.abort();
        const actual = existsSync(file) && statSync(file).isFile() ? file : resolve(buildDir, "index.html");
        const type = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".geojson": "application/json", ".wasm": "application/wasm", ".woff2": "font/woff2" }[extname(actual)];
        return route.fulfill({ path: actual, contentType: type || "application/octet-stream" });
      }
      return route.fulfill({ response: await route.fetch({ url: base + url.pathname + url.search }) });
    });
    for (const [path, selector] of (transferOnly ? routes.filter(([name]) => name === "/transfer") : routes)) {
      await page.goto(origin + path, { waitUntil: "domcontentloaded" });
      try { await page.locator(selector).first().waitFor({ timeout: 18000 }); }
      catch (error) { console.error(path, page.url(), (await page.locator("body").textContent())?.slice(-950)); throw error; }
      if (mobile && path === "/transfer") {
        // Physical iOS paints date/time widgets wider when their padding and
        // border are added outside the reported CSS width. Emulate that stress.
        const stress = await page.addStyleTag({ content: ".rail-transfer-fields input:is([type=date],[type=time]) { box-sizing: content-box !important; }" });
        const controls = await page.locator(".rail-transfer-fields input:is([type=date],[type=time])").evaluateAll(inputs => inputs.map(input => {
          const label = input.closest("label");
          const control = input.closest(".rail-transfer-native-picker") || input;
          const bounds = control.getBoundingClientRect(), target = input.getBoundingClientRect(), field = label.getBoundingClientRect();
          return { type: input.type, aligned: Math.abs(bounds.left - field.left) <= 1 && Math.abs(bounds.right - field.right) <= 1, contained: target.right <= bounds.right + 1 && target.left >= bounds.left - 1, tappable: target.height >= 44 };
        }));
        await stress.evaluate(style => style.remove());
        assert.deepEqual(controls, ["date", "time"].map(type => ({ type, aligned: true, contained: true, tappable: true })), width + " transfer date/time paint bounds");
      }
      const problems = await page.evaluate(({ mobile, path }) => {
        const visible = e => e.getClientRects().length && getComputedStyle(e).visibility !== "hidden";
        const bad = [];
        if (document.documentElement.scrollWidth > innerWidth + 1) bad.push("whole page overflow");
        const inputs = [...document.querySelectorAll(".rail-page input:not([type=checkbox]),.rail-page select")].filter(visible);
        for (const e of inputs) {
          const bounds = e.getBoundingClientRect(), owner = e.closest("label")?.getBoundingClientRect();
          if (bounds.right > innerWidth + 1 || bounds.left < -1 || owner && bounds.right > owner.right + 1) bad.push(e.outerHTML.slice(0, 110));
        }
        const arrows = [...document.querySelectorAll("svg.lucide-arrow-up-right, svg.lucide-external-link")].filter(visible);
        for (const a of arrows) {
          const link = a.closest("a[target=_blank][href]");
          if (!link || !/^https?:$/.test(new URL(link.href).protocol)) bad.push("bad arrow: " + a.parentElement.textContent.trim());
        }
        if (mobile && path === "/transfer" && getComputedStyle(document.querySelector(".rail-transfer-fields")).gridTemplateColumns.split(" ").length !== 1) bad.push("phone transfer should use one column");
        return bad;
      }, { mobile, path });
      assert.deepEqual(problems, [], width + " " + path);
    }
    if (mobile && !standalone && !transferOnly) {
      const nav = page.getByRole("navigation", { name: "主导航" });
      assert.equal(await nav.isVisible(), false, "collapsed portal navigation");
      const menu = page.getByRole("button", { name: "站点菜单" });
      await menu.click();
      await nav.waitFor({ state: "visible" });
      const opens = await nav.locator("a").evaluateAll(links => links.map(link => ({ title: link.textContent.trim(), blank: link.target === "_blank", arrow: !!link.querySelector(".nav-external-icon") })));
      assert(opens.every(link => link.blank === link.arrow), "all header arrows agree with target");
      const external = opens.filter(link => link.blank);
      assert.equal(external.length, 7, "seven marked header links");
      for (const item of (width === 320 ? external : external.filter(link => link.title === "Pixiv"))) {
        const link = nav.getByRole("link", { name: item.title, exact: true });
        const href = await link.getAttribute("href");
        const [popup] = await Promise.all([page.waitForEvent("popup"), link.click()]);
        await popup.waitForURL(href);
        await popup.close();
        assert.equal(await nav.isVisible(), false, "menu closes after a new-tab link");
        await menu.click();
      }
      await nav.getByRole("link", { name: "余票", exact: true }).click();
      await page.waitForURL(origin + "/ticket");
      assert.equal(await nav.isVisible(), false, "menu closes after navigation");
      if (!live) {
        await page.locator(".status-notice").waitFor();
        assert.equal(await page.locator(".status-notice-track").evaluate(e => getComputedStyle(e).animationName), "none", "no clipped mobile ticker");
      }
    }
    if (mobile && standalone) {
      assert.equal(await page.locator(".rail-install-trigger").isVisible(), false, "installed CR does not offer installation");
      const appCenter = page.getByRole("button", { name: "应用与更新", exact: true });
      await appCenter.click();
      const dialog = page.getByRole("dialog", { name: "应用与更新", exact: true });
      await dialog.waitFor();
      assert.equal(await dialog.locator("ol").isVisible(), false, "installed CR hides setup steps");
      await dialog.getByRole("button", { name: "关闭应用窗口" }).click();
    }
    if (mobile && !standalone && process.env.CR_EXPECT_PWA === "1") {
      const launcher = page.getByRole("button", { name: "安装应用", exact: true });
      await launcher.click();
      await page.getByRole("dialog", { name: "安装与应用" }).waitFor({ state: "visible" });
      assert.equal(await page.locator("#yukino-install-app .launcher").isVisible(), false, "floating launcher hidden");
      await page.getByRole("button", { name: "关闭安装窗口" }).click();
    }
    console.log(engine.name(), width, transferOnly ? "CR transfer" : "all 5 CR views");
    if (!live) await page.context().unrouteAll({ behavior: "ignoreErrors" });
    await page.close();
  }
} finally { await browser.close(); }
