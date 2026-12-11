// #563: CI's E2E job was cancelled at its 20-minute limit whenever a PR selected every suite (~680
// scenarios on one runner with one worker). scripts/e2e-affected.js now splits the selection in shards of
// whole suites (shardPlan), ci.yml runs one job per shard, and scripts/e2e-shard-summary.js says when a
// shard ran out of time and how many scenarios were left. Checked here: every selected scenario of the
// repository's feature files is picked by exactly one shard's grep (read the way Playwright reads it), for
// one suite, every suite and none; a small selection stays one shard; the summary; ci.yml's wiring.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const ROOT = path.join(__dirname, '..');
const { MAX_SHARDS, PER_SHARD, affected, laneCounts, shardLines, shardPlan } = require('../scripts/e2e-affected');
const { markdown, summarize } = require('../scripts/e2e-shard-summary');
const { featureFiles, parseFeature, readSuites } = require('../scripts/e2e-inventory');

// every scenario of the default lanes (CI runs neither @slow, @webgl nor @exploratory), as Playwright
// greps it: the title path and the tags, joined by spaces (TestCase._grepTitleWithTags)
const scenarios = featureFiles(ROOT).flatMap((f) => parseFeature(fs.readFileSync(path.join(ROOT, f), 'utf8'))
  .filter((sc) => !sc.tags.some((t) => /^@(slow|webgl|exploratory)$/.test(t)))
  .map((sc) => ({ id: `${f} › ${sc.name}`, tags: sc.tags, title: `${f}.spec.js ${sc.name} ${sc.tags.join(' ')}` })));

// Playwright's --grep / --grep-invert: case-insensitive regexes (forceRegExp)
const picks = (shard, title) => new RegExp(shard.grep, 'i').test(title) && !(shard.invert && new RegExp(shard.invert, 'i').test(title));

// each scenario's shards: a scenario must run once when it is @smoke or of a selected suite, else never
function checkPartition(plan, selected) {
  const chosen = new Set(selected);
  const wrong = [];
  for (const sc of scenarios) {
    const n = plan.filter((s) => picks(s, sc.title)).length;
    const suite = (sc.tags.find((t) => t.startsWith('@screen-')) || '').slice('@screen-'.length);
    const expected = sc.tags.includes('@smoke') || chosen.has(suite) ? 1 : 0;
    if (n !== expected) wrong.push(`${sc.id}: in ${n} shard(s), expected ${expected}`);
  }
  assert.deepEqual(wrong, [], wrong.slice(0, 10).join('\n'));
}

const counts = laneCounts(ROOT);

test('#563 one suite: one shard that runs the smoke set and that suite, each scenario once', () => {
  const sel = affected({ root: ROOT, files: ['fronts/ai/views/nightwatch/panel.js'] });
  const plan = shardPlan({ suites: sel.suites, counts });
  assert.equal(plan.length, 1, 'a small selection keeps one job');
  assert.deepEqual(plan[0], { ...plan[0], shard: 1, of: 1, suites: 'night-watch', invert: '' });
  assert.match(plan[0].grep, /@smoke/);
  checkPartition(plan, sel.suites);
});

test('#563 every suite (a packages/ui-kit/style.css change): several shards, every scenario in exactly one', () => {
  const sel = affected({ root: ROOT, files: ['packages/ui-kit/style.css'] });
  assert.equal(sel.count, readSuites(ROOT).length);
  const plan = shardPlan({ suites: sel.suites, counts });
  assert.ok(plan.length > 1 && plan.length <= MAX_SHARDS, `${plan.length} shards`);
  checkPartition(plan, sel.suites);
  // every suite in exactly one shard
  const placed = plan.flatMap((s) => s.suites.split(',').filter(Boolean));
  assert.deepEqual([...placed].sort(), [...sel.suites].sort());
  // only shard 1 runs the smoke set; every shard knows how many there are
  assert.deepEqual(plan.map((s) => s.invert), ['', ...plan.slice(1).map(() => '@smoke')]);
  assert.ok(plan.every((s, i) => s.shard === i + 1 && s.of === plan.length));
  // balanced: no shard is more than one suite's scenarios above another
  const loads = plan.map((s) => s.scenarios);
  const biggest = Math.max(...Object.values(counts.suites));
  assert.ok(Math.max(...loads) - Math.min(...loads) <= biggest, `loads ${loads.join(', ')}`);
  assert.equal(loads.reduce((a, b) => a + b, 0), counts.smoke + sel.suites.reduce((n, s) => n + (counts.suites[s] || 0), 0));
});

test('#563 no suite touched: one shard with the smoke set only', () => {
  const sel = affected({ root: ROOT, files: ['packages/engine/engine/affected-tests.js'] });
  const plan = shardPlan({ suites: sel.suites, counts });
  assert.deepEqual(plan, [{ shard: 1, of: 1, suites: '', scenarios: counts.smoke, grep: '@smoke', invert: '' }]);
  checkPartition(plan, []);
});

test('#563 shardPlan: sizes from the scenarios, a cap, and no shard left empty', () => {
  const c = { smoke: 10, suites: { a: 30, b: 30, c: 20, d: 0 } };
  assert.equal(shardPlan({ suites: ['a'], counts: c, perShard: 40 }).length, 1, '40 scenarios: one shard');
  const plan = shardPlan({ suites: ['a', 'b', 'c', 'd'], counts: c, perShard: 40 });
  assert.equal(plan.length, 3);
  assert.deepEqual(plan.map((s) => s.scenarios).sort((x, y) => x - y), [30, 30, 30]);
  assert.ok(plan.every((s) => s.suites !== ''), 'every shard has a suite');
  assert.equal(plan.filter((s) => s.suites.split(',').includes('d')).length, 1, 'a suite with no scenario in the lanes still goes somewhere');
  assert.equal(shardPlan({ suites: ['a', 'b', 'c'], counts: c, perShard: 10, maxShards: 2 }).length, 2, 'never over the cap');
  // a shard whose suites have no scenario in the default lanes gives them to shard 1
  const empty = shardPlan({ suites: ['d'], counts: { smoke: 50, suites: {} }, perShard: 40 });
  assert.deepEqual(empty.map((s) => [s.shard, s.of, s.suites]), [[1, 1, 'd']]);
  assert.match(shardLines(plan, 40)[0], /about 90 scenarios .* in 3 shards; none left to the nightly run/);
  assert.match(shardLines([{ shard: 1, of: 1, suites: '', scenarios: 60 }], 40)[0], /over 40 a shard/);
  assert.ok(PER_SHARD > 0 && MAX_SHARDS > 1);
});

// ---- the shard's summary ------------------------------------------------------------------------------

const spec = (title, status, results) => ({ title, file: 'features/x.feature.spec.js', ok: status !== 'unexpected', tests: [{ expectedStatus: 'passed', status, results }] });
const report = (specs, errors = []) => ({ errors, stats: { duration: 900000 }, suites: [{ title: 'features/x.feature.spec.js', file: 'features/x.feature.spec.js', specs: [], suites: [{ title: 'Backlog', specs }] }] });

test('#563 a shard that ran out of time says so, with how many scenarios were left and which', () => {
  const r = report([
    spec('A @screen-backlog-board', 'expected', [{ status: 'passed' }]),
    spec('B @screen-backlog-board', 'unexpected', [{ status: 'failed' }]),
    spec('C @screen-backlog-board', 'unexpected', [{ status: 'interrupted' }]),
    spec('D @screen-backlog-board', 'skipped', []),
  ], [{ message: '\u001b[31mTimed out waiting 900s for the test suite to run\u001b[39m' }]);
  const s = summarize(r);
  assert.deepEqual({ passed: s.passed, failed: s.failed, notRun: s.notRun.length, timedOut: s.timedOut, total: s.total }, { passed: 1, failed: 1, notRun: 2, timedOut: true, total: 4 });
  const { text, annotation } = markdown({ shard: '3/15', suites: 'backlog-board', limit: 15, report: r });
  assert.match(text, /### E2E shard 3\/15/);
  assert.match(text, /1 passed, 1 failed, 2 not run \(of 4\), 15\.0 min/);
  assert.match(text, /ran out of time \(Playwright's 15-minute limit for the shard\): 2 of 4 scenarios were left/);
  assert.match(text, /Backlog › D @screen-backlog-board/);
  assert.match(annotation, /^::error title=E2E shard 3\/15 ran out of time::2 of 4 scenarios were left/);
});

test('#563 a shard that finished has no annotation; a missing report is said plainly', () => {
  const ok = markdown({ shard: '1/2', suites: 'inbox', report: report([spec('A @smoke', 'expected', [{ status: 'passed' }])]) });
  assert.equal(ok.annotation, null);
  assert.match(ok.text, /Suites: inbox, and the smoke set/);
  assert.match(ok.text, /1 passed, 0 failed, 0 not run \(of 1\)/);
  const none = markdown({ shard: '2/2', suites: 'inbox', report: null });
  assert.match(none.text, /No E2E report/);
  assert.match(none.annotation, /^::error title=E2E shard 2\/2::no E2E report/);
});

// ---- ci.yml ---------------------------------------------------------------------------------------------

test('#563 ci.yml: e2e runs e2e-plan\'s shards, inside its limit, and `test` needs every shard', () => {
  const ci = yaml.load(fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8'));
  const plan = ci.jobs['e2e-plan'];
  assert.ok(plan.steps.some((s) => (s.run || '').includes('then node scripts/e2e-affected.js --all')), 'a pull request takes every suite (owner, 2026-12-11)');
  assert.match(plan.outputs.matrix, /steps\.sel\.outputs\.matrix/);
  const e2e = ci.jobs.e2e;
  assert.deepEqual(e2e.needs, 'e2e-plan');
  assert.match(e2e.strategy.matrix, /fromJSON\(needs\['e2e-plan'\]\.outputs\.matrix\)/);
  assert.equal(e2e.strategy['fail-fast'], false);
  const run = e2e.steps.find((s) => /test:e2e/.test(s.run || ''));
  const limit = Number(/--global-timeout (\d+)/.exec(run.run)[1]) / 60000;
  assert.ok(limit < run['timeout-minutes'] && run['timeout-minutes'] < e2e['timeout-minutes'], 'Playwright stops first, then the step, then the job');
  assert.match(run.run, /--grep-invert/);
  const summary = e2e.steps.find((s) => /e2e-shard-summary\.js/.test(s.run || ''));
  assert.equal(summary.if, 'always()');
  assert.match(summary.run, new RegExp(`--limit ${limit}\\b`));
  assert.ok(!JSON.stringify(e2e).includes('secrets.'), 'no secret: a fork\'s PR runs it the same way');
  assert.ok(ci.jobs.test.needs.includes('e2e') && ci.jobs.test.needs.includes('e2e-plan'));
  assert.match(ci.jobs.test.steps.find((s) => s.id === 'verdict').run, /needs\.e2e\.result \}\}" = "success"/);
});
