// The E2E selection of a pull request in CI (ci.yml's `e2e-plan` and `e2e` jobs, owner decision of
// 2026-12-07): the files the PR changed → the screen suites of e2e-suites.json they touch, with the same
// mapping a run uses (scripts/e2e-screens.js selectE2e, #218), split in shards (#563). No suite touched
// (the engine, docs, CI): count=0 and the smoke set alone, one shard. A file every screen loads
// (packages/shared/, #522): every suite. The full suite runs every night (e2e-nightly.yml).
//   node scripts/e2e-affected.js --base HEAD^1 [--head HEAD]   git diff --name-only <base> <head>
//   node scripts/e2e-affected.js --files a.js,b.js             the given files (tests, by hand; '' = none)
//   node scripts/e2e-affected.js --all                         every suite (ci.yml by hand, to measure)
// Writes to $GITHUB_OUTPUT (stdout when unset):
//   count=<n>   suites=<a,b>   grep=@screen-a(?![-a-z])|@screen-b(?![-a-z])   (no @smoke)
//   shards=<n>  matrix={"include":[{ shard, of, suites, scenarios, grep, invert }, …]}
// and logs each suite with the files that matched it (suiteLines), then each shard.
// Shards (#563): one hosted runner runs one E2E worker (~10 s a scenario), so a selection of every suite
// (~660 scenarios of the default lanes) cannot end inside one job's limit. A shard holds whole suites
// (every scenario has exactly one @screen- tag, so it runs in exactly one shard); shard 1 also holds the
// smoke set, and every other shard leaves @smoke out (`invert`), so a smoke scenario of a suite of
// shard 3 runs once, in shard 1. Each shard runs both lanes of playwright.config.js, @visual one at a time.
// Size: ceil(scenarios / PER_SHARD) shards, at most MAX_SHARDS, so a selection of up to PER_SHARD
// scenarios (the smoke set and a suite or two) keeps one job; suites go to the least loaded shard,
// largest first. The scenarios are counted in the default lanes (no @slow, @webgl, @exploratory; a
// Scenario Outline once): an estimate to balance the shards, never a filter. Nothing is left to the
// nightly run: past MAX_SHARDS the shards grow, and the log says so.
//   affected({ root, files, all }) → { count, suites, grep, lines }
//   laneCounts(root)               → { suites: { <suite>: n }, smoke: n } (smoke ones counted in smoke only)
//   shardPlan({ suites, counts })  → [{ shard, of, suites, scenarios, grep, invert }]

'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { grepOf, selectE2e, suiteLines } = require('./e2e-screens');
const { featureFiles, parseFeature, readSuites } = require('./e2e-inventory');

const ROOT = path.join(__dirname, '..');
// ~10 s a scenario on a hosted runner with one worker (the @smoke step of 2026-12-09: 2.4 min for the
// smoke set, bddgen included): 40 scenarios are ~7 min, well inside the shard's Playwright limit in ci.yml
const PER_SHARD = 40;
// the free plan runs 20 jobs at once and the other CI jobs take ~14 of them: more shards only queue
const MAX_SHARDS = 15;
const SMOKE = '@smoke';
// out of the default lanes (playwright.config.js): CI runs neither
const OUT_OF_LANES = /^@(slow|webgl|exploratory)$/;

/** The touched suites of `files` (every suite with `all`), their grep without @smoke and the log lines. */
function affected({ root = ROOT, files = [], all = false } = {}) {
  const sel = all
    ? { suites: readSuites(root).map((s) => ({ suite: s.suite, files: [] })), wide: [] }
    : selectE2e({ root, files });
  const names = sel.suites.map((s) => s.suite);
  const grep = names.length ? grepOf([], names).replace(/\|@smoke$/, '') : '';
  let lines;
  if (all) lines = [`E2E: every suite (${names.length}), asked by hand (--all)`];
  else if (names.length) lines = suiteLines(sel.suites, {}, sel.wide);
  else lines = ['E2E: no screen suite touched by this change: the smoke set only (the full suite runs every night)'];
  return { count: names.length, suites: names, grep, lines };
}

/**
 * The scenarios of the default lanes per @screen- suite, and the smoke set apart: a @smoke scenario runs
 * in shard 1 whatever its suite, so it counts in `smoke` only.
 */
function laneCounts(root = ROOT) {
  const out = { suites: {}, smoke: 0 };
  for (const f of featureFiles(root)) {
    let scenarios = [];
    try { scenarios = parseFeature(fs.readFileSync(path.join(root, f), 'utf8')); } catch { scenarios = []; }
    for (const sc of scenarios) {
      if (sc.tags.some((t) => OUT_OF_LANES.test(t))) continue;
      if (sc.tags.includes(SMOKE)) { out.smoke++; continue; }
      const tag = sc.tags.find((t) => t.startsWith('@screen-'));
      if (!tag) continue;
      const name = tag.slice('@screen-'.length);
      out.suites[name] = (out.suites[name] || 0) + 1;
    }
  }
  return out;
}

/**
 * The shards of a selection: shard 1 holds the smoke set and its suites (grep `…|@smoke`); the others hold
 * their suites with @smoke left out (`invert`). Each suite is in exactly one shard. A shard left with no
 * scenario (its suites have none in the default lanes) gives its suites to shard 1, so no shard runs empty.
 */
function shardPlan({ suites = [], counts = { suites: {}, smoke: 0 }, perShard = PER_SHARD, maxShards = MAX_SHARDS } = {}) {
  const weight = (s) => counts.suites[s] || 0;
  const total = counts.smoke + suites.reduce((n, s) => n + weight(s), 0);
  const n = Math.max(1, Math.min(maxShards, Math.ceil(total / perShard)));
  const bins = Array.from({ length: n }, (_, i) => ({ suites: [], scenarios: i === 0 ? counts.smoke : 0 }));
  const order = [...suites].sort((a, b) => weight(b) - weight(a) || a.localeCompare(b));
  for (const s of order) {
    // the least loaded shard, the first one on a tie
    const bin = bins.reduce((best, b) => (b.scenarios < best.scenarios ? b : best), bins[0]);
    bin.suites.push(s);
    bin.scenarios += weight(s);
  }
  for (const b of bins.slice(1)) {
    if (b.scenarios > 0) continue;
    bins[0].suites.push(...b.suites);
    b.suites = [];
  }
  const kept = bins.filter((b, i) => i === 0 || b.suites.length);
  return kept.map((b, i) => {
    const names = [...b.suites].sort();
    const tags = names.length ? grepOf([], names).replace(/\|@smoke$/, '') : '';
    return {
      shard: i + 1,
      of: kept.length,
      suites: names.join(','),
      scenarios: b.scenarios,
      grep: i === 0 ? (tags ? `${tags}|${SMOKE}` : SMOKE) : tags,
      invert: i === 0 ? '' : SMOKE,
    };
  });
}

/** The log lines of a plan: the total, then one line per shard. */
function shardLines(plan, perShard = PER_SHARD) {
  const total = plan.reduce((n, s) => n + s.scenarios, 0);
  const over = plan.some((s) => s.scenarios > perShard)
    ? ` (over ${perShard} a shard: the shards are at their maximum, ${plan.length}, and grow)`
    : '';
  const head = `E2E: about ${total} scenarios (default lanes) in ${plan.length} shard${plan.length === 1 ? '' : 's'}${over}; none left to the nightly run`;
  return [head, ...plan.map((s) => `E2E: shard ${s.shard}/${s.of}: ~${s.scenarios} scenarios${s.shard === 1 ? ', the smoke set' : ''}${s.suites ? `, ${s.suites.split(',').join(', ')}` : ''}`)];
}

/** { base, head, files, all }: `--base <ref>`, `--head <ref>` (HEAD), `--files <a,b>` (null without it), `--all`. */
function parseArgs(argv) {
  const out = { base: null, head: 'HEAD', files: null, all: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--base') out.base = argv[++i] || '';
    else if (argv[i] === '--head') out.head = argv[++i] || 'HEAD';
    else if (argv[i] === '--files') out.files = String(argv[++i] || '').split(',').map((f) => f.trim()).filter(Boolean);
    else if (argv[i] === '--all') out.all = true;
  }
  return out;
}

const diffFiles = (root, base, head) => execFileSync('git', ['diff', '--name-only', '--no-renames', base, head], { cwd: root, encoding: 'utf8' })
  .split('\n').map((l) => l.trim()).filter(Boolean);

function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  if (!args.files && !args.base && !args.all) { console.error('e2e-affected: --base <ref>, --files <a,b> or --all is required'); return 2; }
  const files = args.all ? [] : (args.files || diffFiles(ROOT, args.base, args.head));
  const res = affected({ root: ROOT, files, all: args.all });
  const plan = shardPlan({ suites: res.suites, counts: laneCounts(ROOT) });
  if (!args.all) console.log(`E2E: ${files.length} changed file(s)`);
  for (const line of [...res.lines, ...shardLines(plan)]) console.log(line);
  const out = `count=${res.count}\nsuites=${res.suites.join(',')}\ngrep=${res.grep}\nshards=${plan.length}\nmatrix=${JSON.stringify({ include: plan })}\n`;
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, out);
  else process.stdout.write(out);
  return 0;
}

if (require.main === module) process.exit(main());

module.exports = {
  affected,
  laneCounts,
  MAX_SHARDS,
  parseArgs,
  PER_SHARD,
  shardLines,
  shardPlan,
};
