import test from 'node:test';
import assert from 'node:assert/strict';
import { checkHuman, publicHumanConfig } from '../turnstile/server.mjs';

const live = { TURNSTILE_SITE_KEY: 'public-key', TURNSTILE_SECRET_KEY: 'secret-key', TURNSTILE_MODE: 'required' };
const action = 'portal_login';
const hostname = h => h === 'www.yukino.bond' || h === 'ln.yukino.bond';
test('reports only public widget configuration and distinguishes missing production keys from off', () => {
  assert.deepEqual(publicHumanConfig({},action), { action, enabled:false, required:false });
  assert.deepEqual(publicHumanConfig(live,action), { action, enabled:true, required:true, siteKey:'public-key' });
  assert.deepEqual(publicHumanConfig({...live,TURNSTILE_SECRET_KEY:''},action), { action, enabled:false, required:true });
});
test('rejects missing and oversized tokens before contacting a third party', async () => {
  const fetcher = async () => assert.fail('Siteverify should not be called');
  for (const token of [undefined, ' ', 'x'.repeat(2049)]) assert.equal((await checkHuman(live, {action,hostname,token},fetcher)).status,403);
  assert.equal(await checkHuman({}, {action,hostname,token:'ignored'},fetcher),null);
});
test('passes only the bounded token to Siteverify and verifies signed purpose and host', async () => {
  const run = (result) => checkHuman(live,{action,hostname,token:'widget-token'},async (url,opts) => {
    assert.equal(url,'https://challenges.cloudflare.com/turnstile/v0/siteverify');
    assert.equal(opts.redirect,'manual');
    assert.equal(new Headers(opts.headers).get('content-type'),'application/json');
    assert.deepEqual(JSON.parse(opts.body),{secret:'secret-key',response:'widget-token'});
    return Response.json(result);
  });
  assert.equal(await run({success:true,action,hostname:'ln.yukino.bond'}),null);
  for (const invalid of [{success:false, action, hostname:'www.yukino.bond'}, {success:true,action:'video_resolve',hostname:'www.yukino.bond'},{success:true,action,hostname:'outside.example'}]) assert.equal((await run(invalid)).status,403);
});
test('does not bypass enforced validation on provider trouble or partial configuration', async () => {
  assert.equal((await checkHuman(live,{action,hostname,token:'x'},async()=>{throw new Error('unavailable')})).status,503);
  assert.equal((await checkHuman({...live,TURNSTILE_SITE_KEY:''},{action,hostname,token:'x'})).status,503);
});
test('completed staged rollout requires a proof and still rejects an invalid supplied token', async () => {
  const env={...live,TURNSTILE_MODE:'staged'};
  assert.equal(publicHumanConfig(env,action).required,true);
  assert.equal((await checkHuman(env,{action,hostname})).status,403);
  assert.equal((await checkHuman(env,{action,hostname,token:'x'},async()=>Response.json({success:false}))).status,403);
});

test('provider transport errors are logged without including credentials or upstream details', async () => {
  const captured = [];
  const oldWarn = console.warn;
  console.warn = (...args) => captured.push(args);
  try {
    const input = {action,hostname,token:'sensitive-proof'};
    assert.equal((await checkHuman(live,input, async () => new Response('sensitive-proof', {status:502}))).status,503);
    assert.equal((await checkHuman(live,input, async () => { throw new Error('secret-key'); })).status,503);
  } finally {
    console.warn = oldWarn;
  }
  assert.deepEqual(captured,[['[turnstile]',action,'upstream-http',502],['[turnstile]',action,'request-failed']]);
});

test('does not follow Siteverify redirects or forward secrets to a redirect target', async () => {
  const targets = [];
  const result = await checkHuman(live,{action,hostname,token:'widget-token'},async (url,opts) => {
    assert.equal(opts.redirect,'manual');
    targets.push(url);
    return new Response(null,{status:302,headers:{Location:'https://outside.example/redirect'}});
  });
  assert.equal(result.status,503);
  assert.deepEqual(targets,['https://challenges.cloudflare.com/turnstile/v0/siteverify']);
});
