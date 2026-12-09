import assert from "node:assert/strict";
import { build } from "esbuild";
import { Miniflare } from "miniflare";

const compiled = await build({ stdin: { contents: `import { officialJson } from './functions/_lib/free-urban-fare'; export default { async fetch() { try { return Response.json(await officialJson(new URL('https://map.bjsubway.com/searchstartend'), fetch, 'https://map.bjsubway.com/')); } catch (error) { return Response.json({ error: String(error), stack: error.stack }, { status: 500 }); } } };`, resolveDir: process.cwd(), loader: "ts" }, bundle: true, platform: "browser", format: "esm", write: false });
let redirected = false;
let requests = 0;
const runtime = new Miniflare({ modules: true, script: compiled.outputFiles[0].text, compatibilityDate: "2026-01-01", outboundService: () => { requests++; return redirected ? new Response(null, { status: 302, headers: { Location: "https://example.net/" } }) : Response.json({ success: true, price: 4 }); } });
try {
  const response = await runtime.dispatchFetch("https://example.com/");
  const value = await response.json();
  console.log(value);
  assert.equal(response.status, 200);
  assert.equal(value.price, 4);
  redirected = true;
  const rejected = await runtime.dispatchFetch("https://example.com/");
  assert.equal(rejected.status, 500);
  assert.match((await rejected.json()).error, /官方票价接口暂不可用/);
  assert.equal(requests, 2);
  console.log("Workers runtime: official JSON accepted; redirect rejected without following it.");
} finally { await runtime.dispose(); }
