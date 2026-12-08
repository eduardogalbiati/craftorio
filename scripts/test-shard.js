// CI's unit jobs (#428): `npm test` split into parallel shards with CRAFTORIO_TEST_SHARD=<i>/<n>
// (scripts/test.js). The whole suite's files, sorted by tier (the slow integration files after the unit
// ones, packages/engine/engine/test-timeouts.js testTier) then by path, are dealt round robin: file k goes
// to shard (k mod n) + 1, so every shard gets its share of the slow files and every file runs in exactly
// one shard. The full flow in mock mode runs in shard 1 only.
//   parseShard('2/3') → { index: 2, total: 3 }; '' or unset → null; anything else throws
//   shardFiles(files, shard, tierOf) → the files of that shard (all of them when shard is null)
'use strict';

function parseShard(value) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const m = String(value).trim().match(/^(\d+)\/(\d+)$/);
  const index = m ? Number(m[1]) : NaN;
  const total = m ? Number(m[2]) : NaN;
  if (!m || total < 1 || index < 1 || index > total) throw new Error(`CRAFTORIO_TEST_SHARD must be <i>/<n> with 1 <= i <= n (got "${value}")`);
  return { index, total };
}

function shardFiles(files, shard, tierOf = () => 'unit') {
  if (!shard) return [...files];
  const rank = (f) => (tierOf(f) === 'integration' ? 1 : 0);
  const ordered = [...files].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0));
  return ordered.filter((_, k) => k % shard.total === shard.index - 1);
}

module.exports = { parseShard, shardFiles };
