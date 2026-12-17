import assert from "node:assert/strict";
import { build } from "esbuild";
import { Miniflare } from "miniflare";

const compiled = await build({ stdin: { contents: `
import { onRequestGet } from './functions/api/rail';
import { onRequestPost as fareRequest } from './functions/api/urban-fare';
import { signJWT } from './functions/_utils/auth';
export default { async fetch(request, env) {
  const url = new URL(request.url);
  const query = new URL('https://cr.yukino.bond/api/rail');
  const date = new Date(Date.now()+8*3600000).toISOString().slice(0,10);
  query.search = new URLSearchParams({ mode: url.pathname === '/warm' ? 'stations' : env.TEST_MODE === 'board' ? 'board' : 'query', date, station: 'IZQ', from: 'IZQ', to: 'XWQ' });
  const fareEnv = { JWT_SECRET: "local-worker-test-only", DB: { prepare: () => ({ bind: () => ({ first: async () => ({ id: 1, name: "Test", email: "test@example.invalid", role: "user" }) }) }) } };
  const token = env.TEST_MODE === 'urban-fare' ? await signJWT({ userId: 1, email: "test@example.invalid", name: "Test", role: "user" }, fareEnv) : '';
  const task = env.TEST_MODE === 'urban-fare' && url.pathname !== '/warm' ? fareRequest({ env: fareEnv, request: new Request('https://example.com/api/urban-fare', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ city: '杭州', date, route: { id: 'lifetime', rides: [{ lineId:'test', line:'1号线', mode:'subway', from:'武林广场', to:'龙翔桥', stops:['武林广场','龙翔桥'] }] } }) }) }) : onRequestGet({ request: new Request(query) });
  if (url.pathname === '/abandon') { void task.catch(() => {}); await new Promise(resolve => setTimeout(resolve, 50)); return new Response('ended', { status: 202 }); }
  return Promise.race([task, new Promise(resolve => setTimeout(() => resolve(new Response('Request reused abandoned work', { status: 504 })), 2000))]);
} };`, resolveDir: process.cwd(), loader: "ts" }, bundle: true, platform: "browser", format: "esm", write: false });
const stations = "@x|广州南|IZQ|guangzhounan|gzn|0@x|广州新塘|XWQ|guangzhouxintang|gzxt|1" + Array.from({ length: 105 }, (_, index) => `@x|站${index}|Z${String.fromCharCode(65 + Math.floor(index / 26))}${String.fromCharCode(65 + index % 26)}|station|s|2`).join("");
for (const stalled of ["init", "query", "board", "urban-fare"]) {
  let calls = 0;
  const runtime = new Miniflare({ modules: true, script: compiled.outputFiles[0].text, compatibilityDate: "2026-01-01", bindings: { TEST_MODE: stalled }, outboundService: async request => {
    const url = new URL(request.url);
    if (url.pathname.endsWith("station_name.js")) return new Response(stations);
    const target = { init: "leftTicket/init", query: "leftTicket/query", board: "queryTrainByStation", "urban-fare": "operation/fare" }[stalled];
    if (url.pathname.includes(target)) {
      if (++calls === 1) await new Promise(resolve => setTimeout(resolve, 5000));
    }
    if (url.pathname.endsWith("leftTicket/init")) return new Response("var CLeftTicketUrl='leftTicket/queryG';", { headers: { "Set-Cookie": "PUBLIC_SESSION=test; Path=/" } });
    if (stalled === "board") return Response.json({ status: true, data: [] });
    if (stalled === "urban-fare") return Response.json({ code: 0, ok: true, data: "2" });
    return Response.json({ status: true, data: { result: [], map: {} } });
  } });
  try {
    assert.equal((await runtime.dispatchFetch("https://example.com/warm")).status, 200);
    assert.equal((await runtime.dispatchFetch("https://example.com/abandon")).status, 202);
    const recovered = await runtime.dispatchFetch("https://example.com/retry");
    const body = await recovered.text();
    assert.equal(recovered.status, 200, `${stalled}: ${body}`);
    const result = JSON.parse(body);
    if (stalled === "urban-fare") assert.equal(result.quote?.amount, 2);
    else assert.deepEqual(stalled === "board" ? result.rows : result.trains, []);
    assert.equal(calls, 2, `${stalled}: retry must own its upstream work`);
    console.log(`Workers request lifetime: abandoned ${stalled} does not poison retry.`);
  } finally { await runtime.dispose(); }
}
