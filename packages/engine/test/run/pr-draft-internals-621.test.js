// #621 the run's side of the draft (engine/run/pr-draft.js prDraftMethods), beside the acceptance tests of its
// decision (pr-draft-621.test.js): marked ready at the end of the `ci` wait, once per PR and head, again after a
// failed command; a CI that skips drafts ends that wait at its gate; what the card says when the suite did not run
// whole here; the version's PR followed while the release waits; no drafts → the whole suite first (the workflows'
// routes). Seams: WorkflowRun on fixtures/tests-on-ci.yaml with an injected probe and machine (as
// tests-on-ci-614.test.js); the methods on a plain object.
require('../../domains/run').useRunComposition(); // #499: WorkflowRun needs the run's composition
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadWorkflow, WorkflowRun } = require('../../engine/workflow');
const { simulated } = require('../../engine/machine-actions');
const { prDraftMethods } = require('../../engine/run/pr-draft');
const { prMonitorSeedMethods } = require('../../engine/run/pr-monitor-seed');
const { evalExpr } = require('../../engine/run/templates');
const RunProgress = require('@craftorio/shared/run-progress-model');

process.env.CRAFTORIO_MOCK_DELAY_SCALE = process.env.CRAFTORIO_MOCK_DELAY_SCALE || '0.05';

const ROOT = path.resolve(__dirname, '..', '..', '..', '..');
const FIRST = 'https://github.com/acme/app/pull/42';
const SECOND = 'https://github.com/acme/app/pull/43';
const STEP = { id: 'pr_monitor' };

// a run with only what the draft methods read; `answers`: the platform command's results in order (the last repeats)
function host({ answers = [{ ok: true }], vars = {}, steps = {}, suites = ['suite'], ...over } = {}) {
  const sent = [];
  const events = [];
  return {
    ...prDraftMethods, ...prMonitorSeedMethods,
    ctx: { vars, steps, inputs: {} },
    wf: { steps: suites.map((id) => ({ id, type: 'suite' })) },
    abort: new AbortController(),
    status: 'running',
    machine: { simulated: false },
    ciRunsOnPrs: () => true,
    ciRunsOnBranchPr: () => true,
    autoMergeCommand: async (c) => { sent.push([c.cli, ...c.args].join(' ')); return answers[Math.min(sent.length, answers.length) - 1]; },
    emitEvent: (type, e) => events.push({ type, ...e }),
    sent,
    events,
    logs: () => events.filter((e) => e.type === 'log').map((e) => e.message),
    ...over,
  };
}
const draft = (ci = 'passed') => ({ state: 'draft', head: 'a1', ci: { status: ci } });

// ---- the PR monitor ------------------------------------------------------------------------------------

test('#621 a hotfix\'s second PR, with the first one\'s head, is marked ready too', async () => {
  const run = host();
  run.startPrMonitorStep({ id: 'pr_monitor' });
  await run.draftStep(STEP, {}, draft(), { head: 'a1' }, {}, FIRST);
  run.startPrMonitorStep({ id: 'bring_monitor' });
  await run.draftStep({ id: 'bring_monitor' }, {}, draft(), { head: 'a1' }, {}, SECOND);
  assert.deepEqual(run.sent.map((c) => /pr ready (\d+)/.exec(c)?.[1]), ['42', '43']);
});

test('#621 a ready command that failed is tried again at the next read, its error said once; a head marked is not', async () => {
  const run = host({ answers: [{ ok: false, error: 'rate limited' }, { ok: false, error: 'rate limited' }, { ok: true }] });
  const card = { head: 'a1' };
  const states = [];
  for (let i = 0; i < 4; i++) { await run.draftStep(STEP, {}, draft(), card, {}, FIRST); states.push(card.draft.state); }
  assert.deepEqual([states, run.sent.length], [['draft', 'draft', 'ready', 'ready'], 3]);
  assert.equal(run.logs().filter((m) => /rate limited/.test(m)).length, 1);
});

test('#621 no CI on pull requests: "tested on this computer" only when the suite ran whole here', async () => {
  const ran = (status, scope) => ({ suite: { output: { status, scope } } });
  const cases = [
    [{ steps: ran('pass', 'full') }, true],
    [{ steps: ran('pass', 'files') }, false],
    [{ steps: ran('pass', 'full'), vars: { tested: 'awaiting CI' } }, false],
    [{ steps: ran('pass', 'full'), vars: { tested: 'not tested on CI' } }, false],
    [{ steps: ran('fail', 'full') }, false],
    [{ suites: [] }, false], // ci.yaml, mockups-export.yaml: no suite step
  ];
  for (const [opts, here] of cases) {
    const run = host({ ...opts, ciRunsOnPrs: () => false });
    const card = { head: 'a1' };
    await run.draftStep(STEP, {}, draft('none'), card, {}, FIRST);
    assert.deepEqual([card.draft.state, !!card.draft.note, !!card.draft.not_on_ci], ['ready', here, !here], JSON.stringify(opts));
    assert.equal(/its suite ran whole/.test(run.logs().join()), here, JSON.stringify(opts));
  }
});

// ---- the ci step ---------------------------------------------------------------------------------------

async function runCi(t, { probes, machine = {} }) {
  const runsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'runs-621-'));
  t.after(() => fs.rmSync(runsDir, { recursive: true, force: true }));
  const sent = [];
  let i = 0;
  const run = new WorkflowRun({
    file: path.join(__dirname, '..', 'fixtures', 'tests-on-ci.yaml'), inputs: {}, mock: true, runsDir,
    machine: { ...simulated(), prCommand: async (c) => { sent.push([c.cli, ...c.args].join(' ')); return { exit_code: 0, output: '' }; }, ...machine },
    mockSequences: { ci_status: ['pending'] },
    probe: async (args) => (args.baseline ? {} : probes[Math.min(i++, probes.length - 1)]),
    waitForSlot: async () => {},
  });
  await run.start();
  return sent;
}

test('#621 the ci wait ended green marks the draft ready there, before any later gate; a PR opened ready is left alone', { timeout: 60000 }, async (t) => {
  const green = { state: 'passed', detail: 'all 2 checks passed', head: 'a2' };
  assert.deepEqual(await runCi(t, { probes: [{ state: 'pending', detail: 'running', head: 'a2', draft: true }, { ...green, draft: true }] }), ['gh pr ready 42 --repo github.com/acme/app']);
  assert.deepEqual(await runCi(t, { probes: [green] }), []);
});

test('#621 the ci step\'s agent answering success is checked by one read before the PR is marked', async () => {
  const step = { id: 'ci', wait: { probe: 'pr_checks' } };
  const after = async (read) => {
    const run = host({ probe: async () => read });
    await run.readyAfterAgent(step, {}, { pr_url: FIRST, ci_status: 'success' });
    return run.sent.length;
  };
  assert.deepEqual([await after({ state: 'passed', draft: true, head: 'a1' }), await after({ state: 'pending', draft: true, head: 'a1' })], [1, 0]);
});

test('#621 no check on a draft past the grace: the wait ends with the reason for its gate; a ready PR goes to the agent', () => {
  const step = { id: 'ci', wait: { probe: 'pr_checks', infra_output: {} } };
  const run = host();
  const r = { state: 'none', detail: 'no check', draft: true };
  assert.equal(run.draftNoChecks(step, r, (key) => `${key}: ${r.detail}`), `infra_output: ${r.detail}`);
  assert.match(r.detail, /skip drafts.*Let it run on draft pull requests/);
  assert.equal(run.draftNoChecks(step, { state: 'none', detail: 'no check' }, () => 'never'), null);
});

// ---- the version's PR ----------------------------------------------------------------------------------

test('#621 the version\'s PR is read while the release waits and marked ready once green', async () => {
  const reads = [draft('running'), draft('passed')];
  const run = host({ probe: async () => reads.shift() });
  await run.watchVersionDraft({ id: 'ship' }, FIRST, { branch: 'develop', interval: 1 });
  assert.deepEqual([run.sent, reads.length], [['gh pr ready 42 --repo github.com/acme/app'], 0]);
});

test('#621 the version\'s PR is followed no more once the run ended', async () => {
  let reads = 0;
  const run = host({ probe: async () => { reads++; run.status = 'failed'; return draft('running'); } });
  await run.watchVersionDraft({ id: 'ship' }, FIRST, { interval: 1 });
  assert.deepEqual([reads, run.sent], [1, []]);
});

// ---- no drafts on the repository --------------------------------------------------------------------------

const routeOf = (wf, id, scope) => wf.steps.find((s) => s.id === id).transitions.find((tr) => evalExpr(String(tr.when), scope));
for (const name of ['chore', 'feature', 'fix', 'refactor']) {
  test(`#621 ${name}: no drafts → the whole suite first when it did not run whole here, else the PR step again, once`, () => {
    const wf = loadWorkflow(path.join(ROOT, 'workflows', `${name}.yaml`));
    const output = { drafts_unavailable: true, pr_url: '', pr_number: 0, ci_status: 'pending', conflict: false, detail: 'no draft here' };
    const scope = (scopeRan, vars) => ({ output, vars, inputs: { mode: 'remote', base_branch: 'main' }, steps: { suite: { output: { status: 'pass', scope: scopeRan } } } });
    for (const id of ['ci', 'pr_open']) {
      assert.deepEqual([
        routeOf(wf, id, scope('files', { tested: 'awaiting CI' })).goto,
        routeOf(wf, id, scope('files', { tested: '' })).goto,
        routeOf(wf, id, scope('full', { tested: '' })).goto,
      ], ['whole_suite', 'whole_suite', id], id);
      assert.ok(!routeOf(wf, id, scope('files', { tested: '', drafts_unavailable: 'yes' })).set?.drafts_unavailable, `${id}: asked once`);
    }
    const suite = wf.steps.find((s) => s.id === 'whole_suite');
    assert.equal(suite.scope, 'full');
    const red = routeOf(wf, 'whole_suite', { output: { status: 'fail' }, inputs: {}, steps: {}, vars: {} });
    assert.deepEqual([red.goto, red.delegate.agent !== undefined], ['whole_suite', true], 'a red whole suite never opens the PR');
  });
}

// ---- the Run screen's station ----------------------------------------------------------------------------

test('#621 the station says draft only while the engine\'s last read of the PR says so', () => {
  const stationOf = (events) => RunProgress.trailOf(events).at(-1);
  const started = { type: 'step.started', step_id: 'ci', visit: 1, iteration: 1, step_type: 'agent', agent: 'ci_pusher', ts: '2026-12-11T10:00:00.000Z' };
  const poll = { type: 'step.probe', step_id: 'ci', probe: 'pr_checks', action: 'poll', state: 'none', ts: '2026-12-11T10:01:00.000Z' };
  assert.deepEqual([stationOf([started, { ...poll, draft: true }]).draft, stationOf([started, { ...poll, draft: true }, poll]).draft], [true, undefined]);
});
