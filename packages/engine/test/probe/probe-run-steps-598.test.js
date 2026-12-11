// #598 The probe's steps inside a run (review round): what probe_report builds from the run's own state, the copy a
// resumed or recovered run finds again, the probe branch the copy pushed and the log each check step gets.
// Seam: WorkflowRun.prototype with its composition (domains/run useRunComposition) on a small run state, as
// test/run/check-step-dir-63.test.js does: runProbeReportStep, restoreRunThrowawayCopy, dropRunProbeBranches,
// runCheckStep. Real git in temp folders; no agent, no real run.
require('../../domains/run').useRunComposition();
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { WorkflowRun } = require('../../engine/workflow');

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'init.defaultBranch=main', '-c', 'core.autocrlf=false', ...args], { cwd, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();

function temp(t, prefix) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  return dir;
}

// a run of the probe's shape: <workspace>/runs/<id>, the given steps and their state
function probeRun(t, { steps, state = {}, trail = [], inputs = {}, vars = {} }) {
  const ws = temp(t, 'probe-ws-598-');
  const runDir = path.join(ws, 'runs', 'run-598');
  fs.mkdirSync(runDir, { recursive: true });
  const events = [];
  const run = Object.assign(Object.create(WorkflowRun.prototype), {
    mock: false, machine: { simulated: false }, runDir, runId: 'run-598', projectId: 'shop', startedAt: Date.now() - 5000,
    worktree: null, throwawayCopy: null, abort: new AbortController(), sessions: new Map(), childRuns: [],
    wf: { steps }, ctx: { steps: state, trail, inputs, vars, worktree_dir: '' },
    emitEvent: (type, ev) => events.push({ type, ...ev }),
  });
  return { run, ws, events };
}

const PROBE_STEPS = [
  { id: 'copy', type: 'throwaway_copy' },
  { id: 'install', type: 'check' },
  { id: 'build', type: 'check' },
  { id: 'tests', type: 'suite' },
  { id: 'break', type: 'break_on_purpose' },
  { id: 'tests_after_break', type: 'suite' },
  { id: 'pull_request', type: 'agent', output_schema: { properties: { status: { type: 'string' } } } },
  { id: 'report', type: 'probe_report' },
];
const done = (output, visits = 1) => ({ output, outputs: [output], visits });
const rowOf = (report, id) => report.steps.find((s) => s.id === id);

test('#598 probe_report: each step\'s time from the run\'s progress, a step not asked for is not_asked and the break noticed', async (t) => {
  const { run } = probeRun(t, {
    steps: PROBE_STEPS,
    state: {
      copy: done({ status: 'pass', dir: '' }),
      install: done({ status: 'pass', command: 'npm ci' }),
      build: done({ status: 'pass', command: 'npm run build' }),
      tests: done({ status: 'pass', command: 'npm test', failures: [] }),
      break: done({ status: 'pass', file: 'src/math.js', description: 'a + b became a - b' }),
      tests_after_break: done({ status: 'fail', command: 'npm test', failures: [{ test: 'add sums two numbers' }] }),
    },
    trail: [{ step: 'install', durationMs: 3000 }, { step: 'install', durationMs: 2000 }, { step: 'tests', durationMs: 7000 }],
  });
  const out = await run.runProbeReportStep({ id: 'report', type: 'probe_report' });
  assert.equal(out.status, 'pass');
  const { report } = out;
  assert.deepEqual(report.steps.map((s) => s.id), ['copy', 'install', 'build', 'tests', 'pull_request'], 'the suite after the break is not a row');
  assert.equal(rowOf(report, 'install').duration_ms, 5000, 'two visits add up');
  assert.equal(rowOf(report, 'tests').duration_ms, 7000);
  assert.equal(rowOf(report, 'pull_request').asked, false, 'open_pr off: not asked for');
  assert.equal(rowOf(report, 'pull_request').what_to_do || '', '');
  assert.deepEqual(report.commands, { install: 'npm ci', build: 'npm run build', tests: 'npm test' });
  assert.deepEqual(report.unnoticed, []);
  assert.equal(report.break?.noticed, true);
  assert.equal(out.comparison.first, true);
});

test('#598 probe_report: no tests, the break is not checked, nothing counts as unnoticed and the message says so', async (t) => {
  // sonda.md, "Sem testes": the break step is not visited (probe.yaml), the report has no break row
  const { run } = probeRun(t, {
    steps: PROBE_STEPS,
    state: {
      copy: done({ status: 'pass', dir: '' }),
      install: done({ status: 'pass', command: 'npm ci' }),
      build: done({ status: 'pass', command: 'npm run build' }),
      tests: done({ status: 'none', command: '', failures: [] }),
    },
  });
  const out = await run.runProbeReportStep({ id: 'report', type: 'probe_report' });
  const { report } = out;
  assert.equal(rowOf(report, 'tests').worked, false);
  assert.ok(String(rowOf(report, 'tests').what_to_do || '').length > 0, 'the missing tests say what to do');
  assert.equal(report.steps.some((s) => s.id === 'break'), false);
  assert.equal(report.break == null, true);
  assert.deepEqual(report.unnoticed, []);
  assert.match(out.message, /nothing broken on purpose was checked/);
});

test('#598 probe_report: a red suite from the start that fails the same way after the break leaves it unnoticed', async (t) => {
  const red = { status: 'fail', command: 'npm test', failures: [{ test: 'cart totals rounds down' }] };
  const { run } = probeRun(t, {
    steps: PROBE_STEPS,
    state: {
      copy: done({ status: 'pass', dir: '' }),
      tests: done(red),
      break: done({ status: 'pass', file: 'src/math.js', description: 'a + b became a - b' }),
      tests_after_break: done(red),
    },
  });
  const { report } = await run.runProbeReportStep({ id: 'report', type: 'probe_report' });
  assert.deepEqual(report.broken_before, ['cart totals rounds down']);
  assert.deepEqual(report.unnoticed.map((u) => u.file), ['src/math.js']);
});

test('#598 probe_report: a copy that failed is a failed row with its message, the later steps skipped', async (t) => {
  const { run } = probeRun(t, {
    steps: PROBE_STEPS,
    state: { copy: done({ status: 'fail', message: 'fatal: repository \'/nowhere\' does not exist' }) },
  });
  const { report } = await run.runProbeReportStep({ id: 'report', type: 'probe_report' });
  assert.equal(rowOf(report, 'copy').worked, false);
  assert.match(JSON.stringify(rowOf(report, 'copy')), /does not exist/, 'the error is in the copy\'s row');
  assert.ok(String(rowOf(report, 'copy').what_to_do || '').length > 0);
  for (const id of ['install', 'build', 'tests', 'pull_request']) {
    assert.equal(rowOf(report, id).worked, false, id);
    assert.notEqual(rowOf(report, id).asked, false, `${id} is skipped, not "not asked"`);
  }
});

test('#598 probe_report: the report is kept for the project and the next probe compares with it', async (t) => {
  const state = { copy: done({ status: 'pass', dir: '' }), install: done({ status: 'pass', command: 'npm ci' }) };
  const first = probeRun(t, { steps: PROBE_STEPS, state });
  const out1 = await first.run.runProbeReportStep({ id: 'report', type: 'probe_report' });
  assert.equal(fs.existsSync(out1.file), true);
  assert.equal(path.relative(first.ws, out1.file).startsWith('..'), false, 'saved in the workspace');
  // the same workspace, a later probe where the install fails
  const second = probeRun(t, { steps: PROBE_STEPS, state: { ...state, install: done({ status: 'fail', command: 'npm ci' }) } });
  second.run.runDir = first.run.runDir;
  const out2 = await second.run.runProbeReportStep({ id: 'report', type: 'probe_report' });
  assert.equal(out2.comparison.first, false);
  assert.deepEqual(out2.comparison.newly_failing, ['install']);
  assert.deepEqual(out2.comparison.fixed, []);
});

test('#598 a resumed run goes on in its copy; a copy that is gone sends it back to the copy step, except at the report', (t) => {
  const copy = temp(t, 'probe-copy-598-');
  const state = { copy: done({ status: 'pass', dir: copy }) };
  const kept = probeRun(t, { steps: PROBE_STEPS, state });
  assert.equal(kept.run.restoreRunThrowawayCopy('tests'), 'tests');
  assert.equal(kept.run.ctx.worktree_dir, copy, 'the later checks and suites work in it again');
  assert.equal(kept.run.throwawayCopy, copy);

  const gone = path.join(copy, 'missing');
  const lost = probeRun(t, { steps: PROBE_STEPS, state: { copy: done({ status: 'pass', dir: gone }) } });
  assert.equal(lost.run.restoreRunThrowawayCopy('tests'), 'copy');
  assert.equal(lost.run.restoreRunThrowawayCopy('report'), 'report', 'the report needs no copy');
  assert.equal(lost.run.restoreRunThrowawayCopy('end'), 'end');

  const none = probeRun(t, { steps: PROBE_STEPS, state: {} });
  assert.equal(none.run.restoreRunThrowawayCopy('install'), 'install', 'no copy made yet: nothing to restore');
});

// a person's repository with a bare remote, and the run's copy of it that pushed probe/run-598
async function pushedProbe(t) {
  const remote = temp(t, 'probe-remote-598-');
  git(remote, 'init', '-q', '--bare');
  const repo = temp(t, 'probe-repo-598-');
  git(repo, 'init', '-q');
  fs.writeFileSync(path.join(repo, 'a.js'), 'module.exports = 1;\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'base');
  git(repo, 'remote', 'add', 'origin', remote);
  git(repo, 'push', '-q', 'origin', 'main');
  const copy = path.join(temp(t, 'probe-copies-598-'), 'run-598');
  git(path.dirname(copy), 'clone', '-q', repo, copy);
  git(copy, 'remote', 'set-url', 'origin', remote);
  git(copy, 'checkout', '-q', '-b', 'probe/run-598');
  fs.writeFileSync(path.join(copy, 'NOTES.md'), 'a harmless change\n');
  git(copy, 'add', '-A');
  git(copy, 'commit', '-q', '-m', 'probe: a harmless change');
  git(copy, 'push', '-q', 'origin', 'probe/run-598');
  return { remote, repo, copy };
}
const remoteBranches = (remote) => git(remote, 'branch', '--list', '--format=%(refname:short)').split('\n').filter(Boolean).sort();

test('#598 the probe branch the copy pushed is deleted from the remote, the person\'s main untouched', async (t) => {
  const { remote, repo, copy } = await pushedProbe(t);
  assert.deepEqual(remoteBranches(remote), ['main', 'probe/run-598']);
  const { run } = probeRun(t, { steps: PROBE_STEPS, inputs: { repo_path: repo } });
  run.throwawayCopy = copy;
  assert.deepEqual(await run.dropRunProbeBranches(), ['probe/run-598']);
  assert.deepEqual(remoteBranches(remote), ['main']);
});

test('#598 a probe branch the person also has locally is left alone', async (t) => {
  const { remote, repo, copy } = await pushedProbe(t);
  git(repo, 'branch', 'probe/run-598');
  const { run } = probeRun(t, { steps: PROBE_STEPS, inputs: { repo_path: repo } });
  run.throwawayCopy = copy;
  assert.deepEqual(await run.dropRunProbeBranches(), []);
  assert.deepEqual(remoteBranches(remote), ['main', 'probe/run-598']);
  assert.equal(git(repo, 'branch', '--list', 'probe/run-598', '--format=%(refname:short)'), 'probe/run-598', 'the person\'s branch stays');
});

test('#598 a run with no copy deletes no branch', async (t) => {
  const { run } = probeRun(t, { steps: PROBE_STEPS });
  assert.deepEqual(await run.dropRunProbeBranches(), []);
  run.throwawayCopy = path.join(os.tmpdir(), 'probe-598-never-made');
  assert.deepEqual(await run.dropRunProbeBranches(), []);
});

test('#598 a workflow with several check steps gives each its own log; with one, the usual name', { timeout: 60000 }, async (t) => {
  const dir = temp(t, 'probe-check-598-');
  const logOf = async (steps, step) => {
    const { run, events } = probeRun(t, { steps });
    await run.runCheckStep({ ...step, dir, command: 'node -v' }, { visits: 1 });
    return events.filter((e) => e.type === 'step.log').map((e) => e.path);
  };
  const install = { id: 'install', type: 'check' };
  const build = { id: 'build', type: 'check' };
  assert.deepEqual(await logOf([install, build], install), ['logs/check-install-1.log']);
  assert.deepEqual(await logOf([install, build], build), ['logs/check-build-1.log']);
  assert.deepEqual(await logOf([install], install), ['logs/check-1.log']);
});
