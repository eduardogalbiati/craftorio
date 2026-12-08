// scripts/test-shard.js (#428): CI's unit jobs run `npm test` in shards (CRAFTORIO_TEST_SHARD=<i>/<n>);
// every file of the suite runs in exactly one shard, the slow files are spread over them, and a bad value
// stops the run instead of silently running nothing (or everything) in a shard.
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseShard, shardFiles } = require('../scripts/test-shard');

const tierOf = (f) => (f.endsWith('.slow.test.js') ? 'integration' : 'unit');
const FILES = [
  'test/a.test.js', 'test/b.test.js', 'test/c.test.js', 'test/d.test.js', 'test/e.test.js',
  'test/x.slow.test.js', 'test/y.slow.test.js', 'test/z.slow.test.js',
];

test('#428 parseShard reads <i>/<n>; unset or empty is no shard', () => {
  assert.deepEqual(parseShard('2/3'), { index: 2, total: 3 });
  assert.deepEqual(parseShard(' 1/1 '), { index: 1, total: 1 });
  assert.equal(parseShard(undefined), null);
  assert.equal(parseShard(''), null);
});

test('#428 parseShard refuses a shard outside 1..n or not <i>/<n>', () => {
  for (const bad of ['0/3', '4/3', '1/0', '2', 'a/b', '1/3/2']) assert.throws(() => parseShard(bad), /CRAFTORIO_TEST_SHARD/, bad);
});

test('#428 the shards cover every file exactly once, and spread the slow files', () => {
  const total = 3;
  const shards = [1, 2, 3].map((index) => shardFiles(FILES, { index, total }, tierOf));
  assert.deepEqual(shards.flat().sort(), [...FILES].sort());
  assert.equal(new Set(shards.flat()).size, FILES.length);
  for (const s of shards) assert.equal(s.filter((f) => tierOf(f) === 'integration').length, 1, JSON.stringify(s));
});

test('#428 no shard keeps every file, in the given order', () => {
  assert.deepEqual(shardFiles(FILES, null, tierOf), FILES);
});
