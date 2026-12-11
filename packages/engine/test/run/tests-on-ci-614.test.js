// #614 where the tests run is a choice: `tests_where: ci` runs here only the run's own test files (suite scope
// `changed`), then waits for the pull request's checks without a run slot (`ciWait`, read by the service's
// onlyWaits); work (an agent turn, a developer's fix) takes a slot again (waitForSlot). Simulated: green at once;
// red then green; a runner lost (re-run once by the engine, never sent to the developer); no checks on the pull
// request (reported not tested on CI); the refusals of Local mode and of a CI that does not run on pull requests.
// Seams: WorkflowRun with an injected `probe` and `waitForSlot` (as ci-fix-wait-447.test.js), fixtures/tests-on-ci.yaml.
require('../../domains/run').useRunComposition(); // #499: these tests start runs, so they hand the run its composition
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { WorkflowRun } = require('../../engine/workflow');
const { simulated } = require('../../engine/machine-actions');

process.env.CRAFTORIO_MOCK_DELAY_SCALE = process.env.CRAFTORIO_MOCK_DELAY_SCALE || '0.05';

const FIXTURE = path.join(__dirname, '..', 'fixtures', 'tests-on-ci.yaml');
const PENDING = { state: 'pending', detail: '1 of 2 checks still running', head: 'a1' };
const RED = { state: 'failed', detail: 'checks failed: unit', head: 'a1', failure_log: 'not ok 3 - adds two numbers', fingerprint: 'red-a1' };
const GREEN = { state: 'passed', detail: 'all 2 checks passed', head: 'a2' };

async function runCi(t, { probes = [GREEN], ciStatus = ['pending'], inputs = {}, machine = null, worktree = null } = {}) {
  const runsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'runs-614-'));
  t.after(() => fs.rmSync(runsDir, { recursive: true, force: true }));
  let i = 0;
  const seen = { pollsWithoutSlot: 0, pollsWithSlot: 0, slotWaits: [] };
  /** @type {any} */
  let run = null;
  run = new WorkflowRun({
    file: FIXTURE, inputs, mock: true, runsDir, ...(machine ? { machine } : {}),
    mockSequences: { ci_status: ciStatus },
    probe: async (args) => {
      if (args.baseline) return {};
      // a simulated run has no worktree: `worktree` stands for the one whose CI files the engine reads (ciRunsOnPrs)
      if (worktree) run.ctx.worktree_dir = worktree;
      // every probe after the first one follows a poll: the run waited without a slot meanwhile
      if (i > 0) seen[run.ciWait ? 'pollsWithoutSlot' : 'pollsWithSlot']++;
      return probes[Math.min(i++, probes.length - 1)];
    },
    // the service's slot queue: records that work took a slot again, and that ciWait was already gone
    waitForSlot: async () => { seen.slotWaits.push(run.ciWait || 'free'); },
  });
  const events = [];
  run.on('event', (ev) => {
    events.push(ev);
    if (ev.type === 'approval.requested') setImmediate(() => run.resolveApproval(ev.approval_id, false));
  });
  await run.start();
  const sent = (step) => events.filter((e) => e.type === 'session.message_sent' && e.step_id === step);
  const finished = events.find((e) => e.type === 'workflow.finished');
  const suite = events.find((e) => e.type === 'step.finished' && e.step_id === 'suite')?.output;
  return { run, events, sent, finished, suite, seen };
}

test('#614 green at once: only the run\'s own test files run here, the run waits for the checks without a slot and ends tested', { timeout: 60000 }, async (t) => {
  const { run, finished, suite, seen, sent } = await runCi(t, { probes: [PENDING, PENDING, GREEN] });
  assert.equal(finished.status, 'success', finished.error);
  assert.equal(suite.selection.mode, 'changed', 'the suite ran the run\'s own test files only');
  assert.deepEqual(suite.selection.files, ['test/simulated.test.js']);
  assert.equal(suite.scope, 'files');
  assert.ok(seen.pollsWithoutSlot >= 2, `the polls waited without a slot (${JSON.stringify(seen)})`);
  assert.equal(seen.pollsWithSlot, 0);
  assert.deepEqual(seen.slotWaits, [], 'green goes on with no work: no wait for a slot');
  assert.equal(sent('ci:delegate').length, 0);
  assert.equal(run.ctx.vars.tested, '', 'tested only once the checks are green');
  assert.equal(run.ciWait, null);
});

test('#614 red then green: the failed job\'s log goes to the developer, who takes a slot again; the checks are waited for again', { timeout: 60000 }, async (t) => {
  const { run, finished, seen, sent } = await runCi(t, { ciStatus: ['pending', 'failed'], probes: [PENDING, RED, PENDING, GREEN] });
  assert.equal(finished.status, 'success', finished.error);
  assert.equal(sent('ci:delegate').length, 1, 'one fix round by the developer');
  assert.match(sent('ci:delegate')[0].text || sent('ci:delegate')[0].message || JSON.stringify(sent('ci:delegate')[0]), /CI failed/);
  assert.ok(seen.slotWaits.length >= 1, 'the woken agent waited for a free slot before working');
  assert.ok(seen.slotWaits.every((w) => w === 'free'), 'ciWait was cleared before the slot queue counted the run');
  assert.ok(seen.pollsWithoutSlot >= 2, JSON.stringify(seen));
  assert.equal(run.ctx.vars.tested, '');
});

test('#614 a runner lost is re-run once by the engine, never sent to the developer', { timeout: 60000 }, async (t) => {
  const reruns = [];
  const machine = { ...simulated(), prCommand: async (c) => { reruns.push([c.cli, ...c.args].join(' ')); return { exit_code: 0, output: '' }; } };
  const lost = { state: 'runner_failed', detail: 'the runner lost communication with the server', head: 'a1', reruns: [{ cli: 'gh', args: ['run', 'rerun', '42', '--failed'] }], fingerprint: 'lost-a1' };
  const { finished, sent, seen } = await runCi(t, { machine, probes: [PENDING, lost, PENDING, GREEN] });
  assert.equal(finished.status, 'success', finished.error);
  assert.deepEqual(reruns, ['gh run rerun 42 --failed']);
  assert.equal(sent('ci:delegate').length, 0, 'no fix round for the CI\'s own failure');
  assert.deepEqual(seen.slotWaits, [], 'the re-run is no work of this machine');
});

test('#614 no checks on the pull request and no CI trigger: handed over as not tested on CI, never as tested', { timeout: 60000 }, async (t) => {
  const machine = { ...simulated(), ciRunsOnPrs: () => false };
  const { run, finished } = await runCi(t, { machine, worktree: os.tmpdir(), probes: [{ state: 'none', detail: 'no check registered on the head commit yet', head: 'a1' }] });
  assert.equal(finished.status, 'success', finished.error);
  assert.equal(run.ctx.vars.tested, 'not tested on CI');
});

test('#614 tests on the CI are refused in Local mode and with a CI that does not run on pull requests, with the reason', async (t) => {
  await assert.rejects(runCi(t, { inputs: { mode: 'local' } }), /need the Remote or Fork \+ PR mode/);
  await assert.rejects(runCi(t, { inputs: { ci: 'release' } }), /CI that runs on pull requests/);
});

test('#614 tests on this computer (the default) keep the whole suite and hold their slot while waiting', { timeout: 60000 }, async (t) => {
  const { finished, suite, seen } = await runCi(t, { inputs: { tests_where: 'local', mode: 'local' }, probes: [PENDING, GREEN] });
  assert.equal(finished.status, 'success', finished.error);
  assert.equal(suite.scope, 'full');
  assert.equal(seen.pollsWithoutSlot, 0);
});
