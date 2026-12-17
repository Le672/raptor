import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { handleSpeed } from '../cloudflare/api.mjs';
const id = crypto.randomUUID(), token = crypto.randomUUID() + crypto.randomUUID();
function database() {
  const sqlite = new DatabaseSync(':memory:'); sqlite.exec(readFileSync(new URL('../cloudflare/schema.sql', import.meta.url), 'utf8'));
  return { sqlite, prepare: sql => ({ run: async () => sqlite.prepare(sql).run(), bind: (...values) => ({ run: async () => sqlite.prepare(sql).run(...values), first: async () => sqlite.prepare(sql).get(...values), all:async()=>({results:sqlite.prepare(sql).all(...values)}) }), first: async () => sqlite.prepare(sql).get() }) };
}
function request(route, body, origin = 'https://speed.yukino.bond') { return new Request('https://speed.yukino.bond/api/speed/' + route, body ? { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(body) } : {}); }
test('durable global totals are idempotent, monotonic and protected by a per-task secret', async () => {
  const DB = database();
  try {
    assert.equal((await handleSpeed(request('session', { id, token }), { DB })).status, 200);
    assert.equal((await handleSpeed(request('session', { id, token }), { DB })).status, 200);
    for (const bytes of [1000, 1000, 500, 2000]) assert.equal((await handleSpeed(request('report', { id, token, bytes, durationMs: 1000 }), { DB })).status, 200);
    let total = await (await handleSpeed(request('totals'), { DB })).json(); assert.equal(total.bytes, 2000); assert.equal(total.sessions, 1);
    const wrong = crypto.randomUUID() + crypto.randomUUID();
    const conflict = await handleSpeed(request('session', { id, token: wrong }), { DB });
    assert.equal(conflict.status, 409); assert.deepEqual((await conflict.json()).acknowledged, { bytes: 2000, durationMs: 1000, finished: false });
    assert.equal((await handleSpeed(request('report', { id, token: wrong, bytes: 3000, durationMs: 1000 }), { DB })).status, 403);
    assert.equal((await handleSpeed(request('report', { id, token, bytes: -1, durationMs: 1000 }), { DB })).status, 400);
    assert.equal((await handleSpeed(request('report', { id, token, bytes: 1e14 + 1, durationMs: 1000 }), { DB })).status, 400);
    assert.equal((await handleSpeed(request('report', { id, token, bytes: 3000, durationMs: 1000 }, 'https://evil.example'), { DB })).status, 403);
    total = await (await handleSpeed(request('totals'), { DB })).json(); assert.equal(total.bytes, 2000);
  } finally { DB.sqlite.close(); }
});
test('a missing database and malformed reports have explicit error responses', async () => {
  assert.equal((await handleSpeed(request('totals'), {})).status, 503);
  const DB = database(); try {
    assert.equal((await handleSpeed(new Request('https://speed.yukino.bond/api/speed/report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'invalid' }), { DB })).status, 400);
    assert.equal((await handleSpeed(new Request('https://speed.yukino.bond/api/speed/report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'x'.repeat(3000) }), { DB })).status, 413);
    assert.equal((await handleSpeed(new Request('https://speed.yukino.bond/api/speed/report', { method: 'OPTIONS', headers: { Origin: 'null' } }), { DB })).status, 204);
  } finally { DB.sqlite.close(); }
});

test('migration seeds existing traffic once and total reads never rescan run history', async () => {
  const DB = database(), queries = [];
  const prepare = DB.prepare;
  DB.prepare = sql => { queries.push(sql); return prepare(sql); };
  try {
    const insert = DB.sqlite.prepare('INSERT INTO speed_runs VALUES(?,?,?,?,?,?,?)');
    for (let i = 0; i < 1000; i++) insert.run(crypto.randomUUID(), 'legacy-hash', 1000, 1000, 1, 1, 1);
    for (let i = 0; i < 25; i++) {
      const result = await (await handleSpeed(request('totals'), { DB })).json();
      assert.equal(result.bytes, 1000000); assert.equal(result.sessions, 1000);
    }
    assert.equal(queries.filter(sql => /SUM\(bytes\)/i.test(sql)).length, 1, 'only startup may seed the aggregate');
    assert.equal(queries.filter(sql => /^SELECT.*FROM speed_runs/i.test(sql)).length, 0);
  } finally { DB.sqlite.close(); }
});

test('old portal subdomains can reconcile reports, while unrelated and deceptive origins remain blocked', async () => {
  const DB = database();
  try {
    for (const host of ['ip','focus','dev','blog','cr','f1','games','rss','news','status','links','box','friends','about','uses','changelog','lab']) {
      const origin = `https://${host}.yukino.bond`, id = crypto.randomUUID(), token = crypto.randomUUID()+crypto.randomUUID();
      const preflight = await handleSpeed(new Request('https://speed.yukino.bond/api/speed/report',{method:'OPTIONS',headers:{Origin:origin}}),{DB});
      assert.equal(preflight.headers.get('Access-Control-Allow-Origin'),origin);
      assert.equal((await handleSpeed(request('session',{id,token},origin),{DB})).status,200);
      assert.equal((await handleSpeed(request('report',{id,token,bytes:100,durationMs:1000},origin),{DB})).status,200);
    }
    for (const origin of ['https://ip.yukino.bond.evil.example','https://evilyukino.bond','http://ip.yukino.bond','https://evil.example']) assert.equal((await handleSpeed(request('session',{id:crypto.randomUUID(),token},origin),{DB})).status,403);
    assert.equal((await (await handleSpeed(request('totals'),{DB})).json()).bytes,1700);
  } finally {DB.sqlite.close();}
});

test('private Speed analytics expose historical aggregates but never task identities', async () => {
  const DB = database();
  try {
    const now = Date.now(), insert = DB.sqlite.prepare('INSERT INTO speed_runs VALUES(?,?,?,?,?,?,?)');
    insert.run('private-task', 'private-hash', 250_000_000, 5000, now - 60_000, now, 1);
    insert.run('other-task', 'other-hash', 5_000_000_000, 10000, now - 60_000, now, 0);
    const opts = user => ({ adminStatus: async () => Response.json({user}) });
    assert.equal((await handleSpeed(request('analytics'), {DB}, opts(null))).status, 401);
    assert.equal((await handleSpeed(request('analytics'), {DB}, opts({role:'user'}))).status, 403);
    const stats = await handleSpeed(request('analytics'), {DB}, opts({ role:'admin' }));
    assert.equal(stats.status,200);
    assert.equal(stats.headers.get('Cache-Control'),'private, no-store');
    const data = await stats.json();
    assert.equal(data.days[0].bytes, 5_250_000_000);
    assert.equal(data.days[0].finished, 1);
    assert.equal(data.distribution.length,2);
    assert.doesNotMatch(JSON.stringify(data),/private-task|private-hash|other-hash/);
  } finally { DB.sqlite.close(); }
});
