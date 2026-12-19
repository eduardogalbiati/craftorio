// #872 scripts/screenshot-diff.js, its pure parts: the PNG decoder, the pixel comparison and the plan
// of captures (the captures themselves run Electron: never in the suite).
const test = require('node:test');
const assert = require('node:assert/strict');
const { solidPng } = require('../scripts/screenshot/helpers');
const { decodePng, diffBitmaps, parseArgs, plan, SIZES } = require('../scripts/screenshot-diff');

test('#872 decodes an RGB PNG into RGBA pixels', () => {
  const img = decodePng(solidPng(3, 2, [10, 20, 30]));
  assert.equal(img.width, 3);
  assert.equal(img.height, 2);
  assert.deepEqual([...img.data.subarray(0, 8)], [10, 20, 30, 255, 10, 20, 30, 255]);
});

test('#872 the same image is 0%, anti-aliasing noise stays under the threshold, a new colour counts', () => {
  const a = decodePng(solidPng(4, 4, [100, 100, 100]));
  assert.equal(diffBitmaps(a, decodePng(solidPng(4, 4, [100, 100, 100]))).percent, 0);
  assert.equal(diffBitmaps(a, decodePng(solidPng(4, 4, [108, 100, 100]))).percent, 0);
  const b = decodePng(solidPng(4, 4, [100, 100, 100]));
  b.data[0] = 200;
  assert.deepEqual(diffBitmaps(a, b), { pixels: 16, changed: 1, percent: 6.25, sizeChanged: false });
  assert.equal(diffBitmaps(a, decodePng(solidPng(4, 3, [100, 100, 100]))).percent, 100);
});

test('#872 every view at 1100x700, 1366x700 and 1920x1080', () => {
  assert.deepEqual(SIZES, ['1100x700', '1366x700', '1920x1080']);
  assert.deepEqual(plan(['run']).map((s) => s.name), ['run-1100x700', 'run-1366x700', 'run-1920x1080']);
  assert.throws(() => parseArgs([]), /--out/);
  assert.equal(parseArgs(['--out', 'x']).ref, 'main');
  assert.throws(() => parseArgs(['--out', 'x', '--sizes', 'big']), /WIDTHxHEIGHT/);
});

test('#872 one pair compares without --out, and a stricter threshold counts smaller moves', () => {
  assert.deepEqual(parseArgs(['--compare', 'before.png', 'after.png']).compare, ['before.png', 'after.png']);
  assert.deepEqual(parseArgs(['--out', 'x', '--views', 'run,backlog']).views, ['run', 'backlog']);
  const a = decodePng(solidPng(2, 2, [100, 100, 100]));
  const b = decodePng(solidPng(2, 2, [108, 100, 100]));
  assert.equal(diffBitmaps(a, b).changed, 0);
  assert.equal(diffBitmaps(a, b, 4).changed, 4);
});

test('#872 a number option that is not a number, or an option without its value, is a clear error', () => {
  assert.throws(() => parseArgs(['--out', 'x', '--threshold', 'abc']), /--threshold/);
  assert.throws(() => parseArgs(['--out', 'x', '--max', 'abc']), /--max/);
  assert.throws(() => parseArgs(['--out', 'x', '--views']), /--views/);
});
