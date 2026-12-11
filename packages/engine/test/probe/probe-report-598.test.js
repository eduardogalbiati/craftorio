// #598 The probe's report as data: packages/engine/domains/probe/report.js (pure) and
// packages/engine/domains/probe/report-store.js (kept for the project, in the workspace). Acceptance tests
// written before the module exists: each test loads it, so a missing module fails each test on its own.
//
// The seams these tests assume:
// - buildReport({ steps, broken_before, break: { file, description, noticed }, stopped }) → a report with
//   `steps` (one per step: id, worked, duration_ms, what_to_do), `broken_before`, `unnoticed` (the files broken
//   on purpose that no test noticed), `commands` ({ <step id>: the command that worked }) and `complete`.
//   A step given as { id, status: 'pass' | 'fail' | 'none' | 'skipped', duration_ms, tries: [{ command, status }] }.
// - canTryAgain(tries): another try is proposed only while no try passed and fewer than MAX_TRIES (3) were made.
// - compareReports(previous, current) → { first, newly_failing, fixed } (step ids, sorted).
// - estimateLimits(previous) → { known, duration_ms, cost_usd }: the limits said before a probe starts.
// - saveReport(workspace, projectId, report) / lastReport(workspace, projectId).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const report = () => require('../../domains/probe/report');
const store = () => require('../../domains/probe/report-store');

const pass = (id, command, duration_ms = 1000) => ({ id, status: 'pass', duration_ms, tries: [{ command, status: 'pass' }] });
const HEALTHY = [
  pass('install', 'npm ci', 30000),
  pass('build', 'npm run build', 12000),
  pass('lint', 'npm run lint', 4000),
  pass('tests', 'npm test', 60000),
];
const stepOf = (r, id) => r.steps.find((s) => s.id === id);

test('#598 a healthy project: every step worked, nothing to do, the commands that work recorded', () => {
  const r = report().buildReport({ steps: HEALTHY, broken_before: [], break: { file: 'src/math.js', description: 'a + b became a - b', noticed: true } });
  assert.deepEqual(r.steps.map((s) => s.id), ['install', 'build', 'lint', 'tests']);
  assert.deepEqual(r.steps.map((s) => s.worked), [true, true, true, true]);
  assert.equal(stepOf(r, 'install').duration_ms, 30000);
  assert.deepEqual(r.steps.map((s) => s.what_to_do || ''), ['', '', '', '']);
  assert.deepEqual(r.commands, { install: 'npm ci', build: 'npm run build', lint: 'npm run lint', tests: 'npm test' });
  assert.deepEqual(r.unnoticed, []);
  assert.deepEqual(r.broken_before, []);
  assert.equal(r.complete, true);
});

test('#598 the command that worked is recorded, not the first one tried', () => {
  const install = { id: 'install', status: 'pass', duration_ms: 50000, tries: [{ command: 'npm install', status: 'fail' }, { command: 'npm ci --legacy-peer-deps', status: 'pass' }] };
  const r = report().buildReport({ steps: [install], broken_before: [] });
  assert.equal(r.commands.install, 'npm ci --legacy-peer-deps');
});

test('#598 a red suite: what was already broken is reported and the probe goes on', () => {
  const steps = [...HEALTHY.slice(0, 3), { id: 'tests', status: 'fail', duration_ms: 20000, tries: [{ command: 'npm test', status: 'fail' }] }, pass('delivery', 'git commit', 500)];
  const r = report().buildReport({ steps, broken_before: ['cart totals rounds down', 'login rejects an expired token'] });
  assert.deepEqual(r.broken_before, ['cart totals rounds down', 'login rejects an expired token']);
  assert.equal(stepOf(r, 'tests').worked, false);
  assert.ok(String(stepOf(r, 'tests').what_to_do || '').length > 0, 'a failed step says what to do');
  assert.equal(stepOf(r, 'delivery').worked, true, 'the steps after it are still reported');
});

test('#598 no tests: the step says what to do and the break went unnoticed', () => {
  const steps = [...HEALTHY.slice(0, 3), { id: 'tests', status: 'none', duration_ms: 0, tries: [] }];
  const r = report().buildReport({ steps, broken_before: [], break: { file: 'src/math.js', description: 'a + b became a - b', noticed: false } });
  assert.equal(stepOf(r, 'tests').worked, false);
  assert.ok(String(stepOf(r, 'tests').what_to_do || '').length > 0);
  assert.deepEqual(r.unnoticed.map((u) => u.file), ['src/math.js']);
  assert.equal('tests' in r.commands, false, 'no command recorded for a step that never worked');
});

test('#598 no install possible: the install says what to do, the later steps are reported as skipped', () => {
  const failed = { id: 'install', status: 'fail', duration_ms: 9000, tries: [{ command: 'npm ci', status: 'fail' }, { command: 'npm install', status: 'fail' }, { command: 'npm install --force', status: 'fail' }] };
  const steps = [failed, { id: 'build', status: 'skipped', duration_ms: 0, tries: [] }, { id: 'tests', status: 'skipped', duration_ms: 0, tries: [] }];
  const r = report().buildReport({ steps, broken_before: [] });
  assert.equal(stepOf(r, 'install').worked, false);
  assert.ok(String(stepOf(r, 'install').what_to_do || '').length > 0);
  assert.deepEqual(r.steps.map((s) => s.id), ['install', 'build', 'tests']);
  assert.deepEqual(r.steps.map((s) => s.worked), [false, false, false]);
  assert.deepEqual(r.commands, {});
});

test('#598 stopped halfway: the report says it is not complete and keeps what ran', () => {
  const r = report().buildReport({ steps: HEALTHY.slice(0, 2), broken_before: [], stopped: true });
  assert.equal(r.complete, false);
  assert.deepEqual(r.steps.map((s) => s.id), ['install', 'build']);
});

test('#598 at most three tries for each step, none after a try that worked', () => {
  const { canTryAgain, MAX_TRIES } = report();
  assert.equal(MAX_TRIES, 3);
  assert.equal(canTryAgain([]), true);
  assert.equal(canTryAgain([{ command: 'a', status: 'fail' }]), true);
  assert.equal(canTryAgain([{ command: 'a', status: 'fail' }, { command: 'b', status: 'fail' }]), true);
  assert.equal(canTryAgain([{ command: 'a', status: 'fail' }, { command: 'b', status: 'fail' }, { command: 'c', status: 'fail' }]), false);
  assert.equal(canTryAgain([{ command: 'a', status: 'fail' }, { command: 'b', status: 'pass' }]), false);
});

test('#598 the comparison with the last probe: what broke since and what was fixed', () => {
  const { buildReport, compareReports } = report();
  const before = buildReport({ steps: [pass('install', 'npm ci'), { id: 'lint', status: 'fail', duration_ms: 1, tries: [{ command: 'npm run lint', status: 'fail' }] }, pass('tests', 'npm test')], broken_before: [] });
  const now = buildReport({ steps: [pass('install', 'npm ci'), pass('lint', 'npm run lint'), { id: 'tests', status: 'fail', duration_ms: 1, tries: [{ command: 'npm test', status: 'fail' }] }], broken_before: [] });
  const diff = compareReports(before, now);
  assert.equal(diff.first, false);
  assert.deepEqual(diff.newly_failing, ['tests']);
  assert.deepEqual(diff.fixed, ['lint']);
});

test('#598 the first probe of a project has nothing to compare with', () => {
  const { buildReport, compareReports } = report();
  const diff = compareReports(null, buildReport({ steps: HEALTHY, broken_before: [] }));
  assert.equal(diff.first, true);
  assert.deepEqual(diff.newly_failing, []);
  assert.deepEqual(diff.fixed, []);
});

test('#598 the limits are said before: the last probe\'s time and cost, unknown for the first one', () => {
  const { estimateLimits } = report();
  assert.deepEqual(estimateLimits({ duration_ms: 420000, cost_usd: 0.35, steps: [] }), { known: true, duration_ms: 420000, cost_usd: 0.35 });
  assert.equal(estimateLimits(null).known, false);
});

test('#598 the report is kept for the project: the last one saved is read back, none before the first', (t) => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-store-598-'));
  t.after(() => fs.rmSync(workspace, { recursive: true, force: true }));
  const { saveReport, lastReport } = store();
  assert.equal(lastReport(workspace, 'shop') == null, true, 'nothing before the first probe');
  saveReport(workspace, 'shop', { finished_at: '2026-12-10T10:00:00.000Z', duration_ms: 1, steps: [] });
  saveReport(workspace, 'shop', { finished_at: '2026-12-11T10:00:00.000Z', duration_ms: 2, steps: [] });
  saveReport(workspace, 'blog', { finished_at: '2026-12-11T11:00:00.000Z', duration_ms: 3, steps: [] });
  assert.equal(lastReport(workspace, 'shop').duration_ms, 2);
  assert.equal(lastReport(workspace, 'blog').duration_ms, 3);
  const written = fs.readdirSync(workspace, { recursive: true }).map(String);
  assert.ok(written.length > 0, 'the reports are files of the workspace');
});
