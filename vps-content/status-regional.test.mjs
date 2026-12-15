import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { signReport, verifyReport, signSample, verifySample, nextIncident, nodeHealth, classifySnapshot } from './status-regional.mjs';

test('samples require a matching signature and recent timestamp', async () => {
  const now = 1796900000000;
  const key = 'unit-test-key-012345678901234567890123456789';
  const signature = await signSample(key, now, '{}');
  assert.equal(await verifySample(key, now, '{}', signature, now), true);
  assert.equal(await verifySample(key, now, '{"spoof":true}', signature, now), false);
  assert.equal(await verifySample(key, now, '{}', signature, now + 360001), false);
  assert.equal(await verifySample('', now, '{}', signature, now), false);
});
test('a third consecutive failure opens and a success clears the incident', () => {
  let state;
  for (let i = 0; i < 2; i++) { state = nextIncident(state, 'error', i); assert.equal(state.open, false); }
  state = nextIncident(state, 'unknown', 2);
  assert.equal(state.open, true);
  state = nextIncident(state, 'reachable', 3);
  assert.equal(state.open, false);
  assert.equal(state.recoveredAt, 3);
});
test('separates missing and stale probe reports', () => {
  assert.equal(nodeHealth(null, 10), 'missing');
  assert.equal(nodeHealth({receivedAt: 1}, 1 + 2700001), 'stale');
  assert.equal(nodeHealth({receivedAt: 1}, 10000), 'current');
});
test('snapshot freshness uses its data version, not the inspection time', () => {
  const now = Date.parse('2026-12-10T13:00:00Z');
  assert.equal(classifySnapshot('rail-map', {snapshotAt:'2026-10-03T20:20:50Z',version:'20261004'}, now).state,'stale');
  assert.equal(classifySnapshot('rail-national', {days:[['2026-12-10',5509],['2026-12-11',5530]]}, now).state,'current');
  assert.equal(classifySnapshot('rail-national', {days:[['2026-12-10',5469]]}, now).state,'stale');
  assert.equal(classifySnapshot('f1', {fetchedAt:'2026-12-10T11:00:00Z',races:[{}],stale:true}, now).state,'stale');
});
test('Ed25519 uses only a public key on the receiving server',()=>{
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  const key=privateKey.export({format:'pem',type:'pkcs8'});
  const pub=publicKey.export({format:'der',type:'spki'}).toString('base64');
  const t=Date.now(); const signed=signReport(key,t,'a');
  assert.equal(verifyReport(pub,t,'a',signed,t),true);
  assert.equal(verifyReport(pub,t,'b',signed,t),false);
  assert.equal(verifyReport(pub,t,'a',signed,t+600000),false);
});
