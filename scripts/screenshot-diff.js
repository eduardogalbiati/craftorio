// #872 The visual check of a styling change (the Tailwind migration's pull requests): captures each
// screen of scripts/screenshot/views at a git ref (before) and as the working tree is (after), at
// 1100x700, 1366x700 and 1920x1080, with scripts/screenshot.js (--ref, --size, --side), then reports
// the share of pixels that differ per capture. A pixel differs when one channel moves more than the
// threshold (anti-aliasing noise stays under it); a capture above --max fails (exit 1). The PNGs are
// decoded here (8-bit RGB/RGBA, what Chromium's capturePage writes), with zlib: no image dependency.
// Its pure parts (decodePng, diffBitmaps, plan) are checked by test/screenshot-diff-872.test.js.
//
//   npm run screenshot:diff -- --out <dir> [--ref main] [--views run,backlog] [--sizes 1366x700]
//                              [--threshold 16] [--max 0.1]
//   node scripts/screenshot-diff.js --compare <before.png> <after.png>   one pair, no capture

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const SIZES = [
  '1100x700',
  '1366x700',
  '1920x1080',
];
const THRESHOLD = 16; // per channel, 0-255
const MAX_PERCENT = 0.1;

/** The pixels of a PNG: { width, height, data } with data RGBA, 4 bytes a pixel. */
function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let at = 8;
  let width = 0;
  let height = 0;
  let type = 0;
  const idat = [];
  while (at < buf.length) {
    const len = buf.readUInt32BE(at);
    const kind = buf.toString('ascii', at + 4, at + 8);
    const body = buf.subarray(at + 8, at + 8 + len);
    if (kind === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      type = body[9];
      if (body[8] !== 8 || ![2, 6].includes(type) || body[12] !== 0) throw new Error('only 8-bit, non-interlaced RGB or RGBA PNGs');
    } else if (kind === 'IDAT') idat.push(body);
    else if (kind === 'IEND') break;
    at += len + 12;
  }
  const bpp = type === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * bpp;
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const row = pixels.subarray(y * stride, (y + 1) * stride);
    const prev = y ? pixels.subarray((y - 1) * stride, y * stride) : Buffer.alloc(stride);
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? row[i - bpp] : 0;
      const b = prev[i];
      const c = i >= bpp ? prev[i - bpp] : 0;
      row[i] = (src[i] + unfilter(filter, a, b, c)) & 0xff;
    }
  }
  if (bpp === 4) return { width, height, data: pixels };
  const data = Buffer.alloc(width * height * 4, 255);
  for (let p = 0; p < width * height; p++) pixels.copy(data, p * 4, p * 3, p * 3 + 3);
  return { width, height, data };
}

function unfilter(filter, a, b, c) {
  if (filter === 0) return 0;
  if (filter === 1) return a;
  if (filter === 2) return b;
  if (filter === 3) return (a + b) >> 1;
  if (filter === 4) {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  }
  throw new Error(`unknown PNG filter ${filter}`);
}

/** Two bitmaps compared: { pixels, changed, percent }; another size counts as every pixel changed. */
function diffBitmaps(a, b, threshold = THRESHOLD) {
  const pixels = Math.max(a.width * a.height, b.width * b.height);
  if (a.width !== b.width || a.height !== b.height) return { pixels, changed: pixels, percent: 100, sizeChanged: true };
  let changed = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    if (Math.abs(a.data[i] - b.data[i]) > threshold || Math.abs(a.data[i + 1] - b.data[i + 1]) > threshold
      || Math.abs(a.data[i + 2] - b.data[i + 2]) > threshold || Math.abs(a.data[i + 3] - b.data[i + 3]) > threshold) changed++;
  }
  return { pixels, changed, percent: pixels ? (changed / pixels) * 100 : 0, sizeChanged: false };
}

/** The captures to make: [{ view, size, name }], every view × size. */
function plan(views, sizes = SIZES) {
  return views.flatMap((view) => sizes.map((size) => ({ view, size, name: `${view}-${size}` })));
}

// the views of scripts/screenshot/views (scripts/screenshot.js VIEWS, loaded only when capturing), sorted
const allViews = () => Object.keys(require('./screenshot').VIEWS).sort();

function parseArgs(argv) {
  const a = { out: null, ref: 'main', views: null, sizes: SIZES, threshold: THRESHOLD, max: MAX_PERCENT, compare: null };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) throw new Error(`${k} takes a value`);
      return v;
    };
    // like scripts/screenshot.js ms(): a finite number, not negative
    const num = () => {
      const n = Number(next());
      if (!Number.isFinite(n) || n < 0) throw new Error(`${k} takes a number`);
      return n;
    };
    if (k === '--out') a.out = next();
    else if (k === '--ref') a.ref = next();
    else if (k === '--views') a.views = next().split(',').filter(Boolean);
    else if (k === '--sizes') a.sizes = next().split(',').filter(Boolean);
    else if (k === '--threshold') a.threshold = num();
    else if (k === '--max') a.max = num();
    else if (k === '--compare') a.compare = [next(), next()];
    else throw new Error(`unknown option ${k}`);
  }
  for (const s of a.sizes) if (!/^\d+x\d+$/.test(s)) throw new Error(`--sizes takes WIDTHxHEIGHT values: ${s}`);
  if (!a.compare && !a.out) throw new Error('--out <dir> is required (the captures and the report go there)');
  return a;
}

function capture(shot, args, side) {
  const electron = require('electron'); // the binary's path, from Node
  const argv = [path.join(__dirname, 'screenshot.js'), '--view', shot.view, '--size', shot.size, '--out', args.out, '--name', shot.name, '--side', side];
  if (side === 'original') argv.push('--ref', args.ref);
  const r = spawnSync(electron, argv, { cwd: ROOT, stdio: 'inherit' });
  return r.status === 0;
}

const pct = (n) => `${n.toFixed(3)}%`;

function main(argv) {
  const args = parseArgs(argv);
  if (args.compare) {
    const d = diffBitmaps(decodePng(fs.readFileSync(args.compare[0])), decodePng(fs.readFileSync(args.compare[1])), args.threshold);
    console.log(`${pct(d.percent)} of ${d.pixels} pixels differ${d.sizeChanged ? ' (the sizes differ)' : ''}`);
    return d.percent > args.max ? 1 : 0;
  }
  const known = allViews();
  for (const v of args.views || []) if (!known.includes(v)) throw new Error(`unknown view ${v}: ${known.join(', ')}`);
  fs.mkdirSync(args.out, { recursive: true });
  const rows = [];
  for (const shot of plan(args.views || known, args.sizes)) {
    const before = path.join(args.out, `${shot.name}.original.png`);
    const after = path.join(args.out, `${shot.name}.modified.png`);
    if (!capture(shot, args, 'original') || !capture(shot, args, 'modified')) {
      rows.push({ ...shot, error: 'capture failed' });
      continue;
    }
    rows.push({ ...shot, ...diffBitmaps(decodePng(fs.readFileSync(before)), decodePng(fs.readFileSync(after)), args.threshold) });
  }
  const failed = rows.filter((r) => r.error || r.percent > args.max);
  const lines = rows.map((r) => `${r.error || r.percent > args.max ? 'DIFF' : 'same'}  ${r.name}  ${r.error || pct(r.percent)}`);
  lines.push(`${failed.length} of ${rows.length} captures differ by more than ${args.max}% (threshold ${args.threshold}, before: ${args.ref})`);
  fs.writeFileSync(path.join(args.out, 'screenshot-diff.txt'), `${lines.join('\n')}\n`);
  console.log(lines.join('\n'));
  return failed.length ? 1 : 0;
}

if (require.main === module) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    console.error(`screenshot-diff: ${e.message}`);
    process.exitCode = 2;
  }
}

module.exports = {
  decodePng,
  diffBitmaps,
  parseArgs,
  plan,
  SIZES,
};
