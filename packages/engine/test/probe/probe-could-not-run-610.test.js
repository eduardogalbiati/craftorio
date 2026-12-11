// #610 The probe tells the truth when a project cannot run: each line of the issue's table, simulated (the eight
// real probes of 2026-12-11, `d8201f3b1`). A suite that ended without running a test (a missing module, a build
// error, a missing tool, no tests) is "could not run", never "already broken" nor a break "nobody noticed"; a tool
// missing on this computer is not the project's fault; the time in the machine's suite queue is not the step's;
// the checks' step has its own advice; the break finds sources of every language the engine knows; the install
// command is found from the project's files when none is given.
//
// Seams (acceptance tests written before the fix):
// - WorkflowRun.prototype.runProbeReportStep on a small run state, as probe-run-steps-598.test.js does;
// - a suite output records its wait for the machine's suite slot as `slot_waited_ms` (suite-slot.js); the report's
//   row tells it apart as `waited_ms`, its `duration_ms` being the step's own time;
// - breakOnPurpose({ dir }) (engine/run/break-on-purpose.js);
// - inputHints(folder) (domains/project/project-inputs.js) → `install_command` found from the project's files.
require('../../domains/run').useRunComposition();
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { WorkflowRun } = require('../../engine/workflow');
const { breakOnPurpose } = require('../../engine/run/break-on-purpose');
const { inputHints } = require('../../domains/project/project-inputs');

function temp(t, prefix) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  return dir;
}

function probeRun(t, { state = {}, trail = [] }) {
  const ws = temp(t, 'probe-ws-610-');
  const runDir = path.join(ws, 'runs', 'run-610');
  fs.mkdirSync(runDir, { recursive: true });
  return Object.assign(Object.create(WorkflowRun.prototype), {
    mock: false, machine: { simulated: false }, runDir, runId: 'run-610', projectId: 'shop', startedAt: Date.now() - 5000,
    worktree: null, throwawayCopy: null, abort: new AbortController(), sessions: new Map(), childRuns: [],
    wf: { steps: PROBE_STEPS }, ctx: { steps: state, trail, inputs: {}, vars: {}, worktree_dir: '' },
    emitEvent: () => {},
  });
}

const PROBE_STEPS = [
  { id: 'copy', type: 'throwaway_copy' },
  { id: 'install', type: 'check' },
  { id: 'build', type: 'check' },
  { id: 'checks', type: 'check' },
  { id: 'tests', type: 'suite' },
  { id: 'break', type: 'break_on_purpose' },
  { id: 'tests_after_break', type: 'suite' },
  { id: 'report', type: 'probe_report' },
];
const done = (output) => ({ output, outputs: [output], visits: 1 });
const rowOf = (report, id) => report.steps.find((s) => s.id === id);
const BROKE = done({ status: 'pass', file: 'src/coupon.js', description: 'src/coupon.js:3: ">" became "<="' });
// a run's vocabulary that has no place in a report about a project
const RUN_WORDS = /\bround \d|\bin the change\b|\bits log\b|\bLog: /i;

// a suite that ended before any test ran, as the suite step writes it (suite-step.js), before and after the break
const couldNotRun = (failure, extra = {}) => {
  const out = { status: 'fail', command: 'npm test', failures: [failure], passed: 0, failed: 0, ...extra,
    message: `The tests failed in round 1 (\`npm test\`): 1 failing test. Log: logs/suite-1.log` };
  return { tests: done(out), break: BROKE, tests_after_break: done(out) };
};

async function reportOf(t, state, trail) {
  const out = await probeRun(t, { state: { copy: done({ status: 'pass', dir: '' }), ...state }, trail })
    .runProbeReportStep({ id: 'report', type: 'probe_report' });
  return { ...out.report, message: out.message };
}

function assertCouldNotRun(report, why) {
  assert.deepEqual(report.broken_before, [], 'a suite that ran no test broke nothing already');
  assert.deepEqual(report.unnoticed, [], 'the break could not be checked: nobody "did not notice" it');
  assert.notEqual(report.break?.noticed, false);
  assert.doesNotMatch(report.message, /went unnoticed/);
  const tests = rowOf(report, 'tests');
  assert.equal(tests.worked, false);
  assert.match(tests.what_to_do, why, 'the one line of the log that says why');
  assert.doesNotMatch(tests.what_to_do, /\(unrecognized failure\)/);
  assert.doesNotMatch(tests.what_to_do, RUN_WORDS);
}

test('#610 Node API, nothing installed: the test file could not load, so nothing is "already broken" nor unnoticed', async (t) => {
  const report = await reportOf(t, couldNotRun({ test: 'test', file: 'test/app.test.js', error: "Error: Cannot find module 'express'\nRequire stack:\n- src/app.js" }));
  assertCouldNotRun(report, /express/);
});

test('#610 Python, its packages not installed: could not run, not broken', async (t) => {
  const report = await reportOf(t, couldNotRun({ test: '(unrecognized failure)', file: '', error: "exit 2: ERROR collecting tests/test_api.py\nModuleNotFoundError: No module named 'flask'" }, { command: 'pytest' }));
  assertCouldNotRun(report, /flask/);
});

test('#610 React with no tests at all: never "(unrecognized failure)" as a broken test', async (t) => {
  const out = { status: 'fail', command: 'vitest run --passWithNoTests', passed: 0, failed: 0,
    failures: [{ test: '(unrecognized failure)', file: '', error: 'exit 1: No test files found, exiting with code 1' }] };
  const report = await reportOf(t, { tests: done(out) });
  assert.deepEqual(report.broken_before, []);
  assert.match(rowOf(report, 'tests').what_to_do, /No test files found/);
});

test('#610 Rust whose `cargo test` could not build: could not run, not "(unrecognized failure)"', async (t) => {
  const report = await reportOf(t, couldNotRun({ test: '(unrecognized failure)', file: '', error: 'exit 101: error[E0432]: unresolved import `serde`\nerror: could not compile `shop` due to 1 previous error' }, { command: 'cargo test' }));
  assertCouldNotRun(report, /could not compile|unresolved import/);
});

test('#610 Go not on this computer: a missing tool, said with how to install it, not a fault of the project', async (t) => {
  const out = { status: 'fail', command: 'go test ./...', exit_code: 127, passed: 0, failed: 0,
    failures: [{ test: '(unrecognized failure)', file: '', error: 'exit 127: sh: 1: go: not found' }] };
  const report = await reportOf(t, { tests: done(out) });
  const what = rowOf(report, 'tests').what_to_do;
  assert.deepEqual(report.broken_before, []);
  assert.match(what, /\bgo\b/);
  assert.match(what, /install/i);
  assert.doesNotMatch(what, /fix the project|read its log/i);
});

test('#610 the time waited for the machine\'s suite slot is told apart from the tests\' own time', async (t) => {
  const out = { status: 'pass', command: 'npm test', passed: 4, failed: 0, failures: [], slot_waited_ms: 329000 };
  const report = await reportOf(t, { tests: done(out) }, [{ step: 'tests', durationMs: 329250 }]);
  const row = rowOf(report, 'tests');
  assert.equal(row.waited_ms, 329000, 'the wait in the queue');
  assert.equal(row.duration_ms, 250, 'the step\'s own time');
});

test('#610 the break counts only after a suite that really ran: a green suite with tests that notices it still counts', async (t) => {
  const report = await reportOf(t, {
    tests: done({ status: 'pass', command: 'npm test', passed: 2, failed: 0, failures: [] }),
    break: BROKE,
    tests_after_break: done({ status: 'fail', command: 'npm test', passed: 0, failed: 2, failures: [{ test: 'coupon applies 10%' }, { test: 'coupon expires' }] }),
  });
  assert.equal(report.break?.noticed, true);
  assert.deepEqual(report.unnoticed, []);
});

test('#610 the checks\' step that found nothing suggests a linter or a type checker, not tests', async (t) => {
  const report = await reportOf(t, { checks: done({ status: 'none', command: '' }) });
  const what = rowOf(report, 'checks').what_to_do;
  assert.match(what, /lint|type check/i);
  assert.doesNotMatch(what, /test command|some tests/i);
});

test('#610 the break finds sources of the languages the engine knows: a .vue component', (t) => {
  const dir = temp(t, 'probe-vue-610-');
  fs.mkdirSync(path.join(dir, 'src'));
  fs.writeFileSync(path.join(dir, 'src', 'Cart.vue'), '<template><p>{{ total(1, 2) }}</p></template>\n<script>\nexport default {\n  methods: {\n    total(a, b) {\n      return a + b;\n    },\n  },\n};\n</script>\n');
  const broken = breakOnPurpose({ dir });
  assert.equal(broken?.file, 'src/Cart.vue');
});

test('#610 with no install command given, the install is found from the project\'s files (the lockfile\'s package manager)', async (t) => {
  const dir = temp(t, 'probe-install-610-');
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'api', dependencies: { express: '^4.0.0' }, scripts: { test: 'node --test' } }));
  fs.writeFileSync(path.join(dir, 'package-lock.json'), JSON.stringify({ name: 'api', lockfileVersion: 3, packages: {} }));
  const hints = await inputHints(dir);
  assert.match(String(hints.install_command || ''), /^npm ci\b/);
});
