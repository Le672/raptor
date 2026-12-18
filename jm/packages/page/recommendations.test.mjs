import test from 'node:test';
import assert from 'node:assert/strict';
import { loadRecommendations, recommendationTopics } from './src/yukino/recommendations.ts';

test('asks for this week by views and keeps the first eight distinct valid works', async () => {
  const signal = new AbortController().signal;
  const first = { id: '101', title: 'First', creator: 'Author' };
  const source = [first, { ...first, title: 'Duplicate' },
    { id: 'bad', title: 'Invalid', creator: '' }, { id: '102', title: ' ', creator: '' },
    ...Array.from({ length: 12 }, (_, index) => ({ id: String(201 + index), title: 'Sample', creator: '' }))];
  const result = await loadRecommendations(async (...args) => {
    assert.deepEqual(args, ['漫画', 1, '0', 'mv', 'w', signal]);
    return { items: source };
  }, signal);
  assert.deepEqual(result.map(({id}) => id), ['101', '201', '202', '203', '204', '205', '206', '207']);
  assert.equal(result[0], first);
});

test('keeps scope clear and leaves a usable topic menu when no recommendations return', async () => {
  assert.deepEqual(await loadRecommendations(async () => ({ items: [] })), []);
  await assert.rejects(loadRecommendations(async () => { throw new Error('offline'); }), /offline/);
  assert.equal(new Set(recommendationTopics.map(({ query }) => query)).size, recommendationTopics.length);
  assert.ok(recommendationTopics.length >= 3);
});
