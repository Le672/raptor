import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseSpeedBackend } from '../cloudflare/backend-mode.mjs';

test('ordinary deployments keep the old origin unless the cutover is explicitly armed',()=>{
  assert.equal(chooseSpeedBackend('speed.yukino.bond','/api/speed/totals',{}),'origin');
  assert.equal(chooseSpeedBackend('speed.yukino.bond','/api/speed/totals',{SPEED_BACKEND:'d1'}),'blocked');
  assert.equal(chooseSpeedBackend('speed.yukino.bond','/api/speed/totals',{SPEED_BACKEND:'d1',SPEED_DB:{}}),'blocked');
  assert.equal(chooseSpeedBackend('speed.yukino.bond','/api/speed/totals',{SPEED_BACKEND:'d1',SPEED_DB:{},SPEED_MIGRATION_VERIFIED:'1'}),'d1');
  assert.equal(chooseSpeedBackend('status.yukino.bond','/api/speed/totals',{SPEED_BACKEND:'d1'}),'unrelated');
  assert.equal(chooseSpeedBackend('speed.yukino.bond','/assets/speed.js',{SPEED_BACKEND:'d1'}),'unrelated');
});

test('drain mode only pauses Speed writes, keeps historical reads, and preserves browser retries',()=>{
  const env={SPEED_BACKEND:'drain'};
  assert.equal(chooseSpeedBackend('speed.yukino.bond','/api/speed/report',env,'POST'),'drain');
  assert.equal(chooseSpeedBackend('speed.yukino.bond','/api/speed/session/',env,'POST'),'drain');
  assert.equal(chooseSpeedBackend('speed.yukino.bond','/api/speed/totals',env,'GET'),'origin');
  assert.equal(chooseSpeedBackend('speed.yukino.bond','/api/speed/report',env,'OPTIONS'),'origin');
});
