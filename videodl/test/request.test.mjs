import {test} from 'node:test';
import assert from 'node:assert/strict';
import {requestJSON} from '../public/request.mjs';

test('bounds a stalled response body and aborts the underlying request', async () => {
  const original = globalThis.fetch;
  let signal;
  globalThis.fetch = async (_, opts) => {
    signal = opts.signal;
    return {json: () => new Promise(() => {})};
  };
  try {
    await assert.rejects(requestJSON('/test', {}, 20), /请求超时/);
    assert.equal(signal.aborted, true);
  } finally { globalThis.fetch = original; }
});

test('cancellation ends a stalled fetch and JSON results preserve the HTTP status', async () => {
  const original = globalThis.fetch;
  const controller = new AbortController();
  globalThis.fetch = () => new Promise(() => {});
  try {
    const pending = requestJSON('/test', {signal: controller.signal});
    controller.abort(new Error('cancelled'));
    await assert.rejects(pending, /cancelled/);
    globalThis.fetch = async () => Response.json({reason:'busy'}, {status:429});
    const {response, data} = await requestJSON('/test');
    assert.equal(response.status, 429);
    assert.deepEqual(data, {reason:'busy'});
  } finally { globalThis.fetch = original; }
});
