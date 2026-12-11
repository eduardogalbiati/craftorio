// #646 regression, written before the fix: the `ci` step of fragments/pr-pipeline.yaml waits for a pull request's
// checks as long as they work, never until a clock ends it, and the person's answer to a red CI reaches the developer.
// Before the fix: `loop.max_duration: 1h` opened ci_failed ("did not pass") with nothing red, or about a red whose
// correction was already pushed; after `max_visits: 5` the answer's text only read the same red again.
// Seams: a whole mock WorkflowRun on the real fragment (ci, ci_failed, pr_monitor), an injected `probe` whose
// snapshots come from the platforms' own JSON (githubSnapshot / gitlabSnapshot), Date mocked: each read of the checks
// moves the clock, the timers stay real.
require('../../domains/run').useRunComposition(); // #499: these tests start runs, so they hand the run its composition
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { WorkflowRun } = require('../../engine/workflow');
const { githubSnapshot, gitlabSnapshot } = require('../../engine/pr-watcher');

process.env.CRAFTORIO_MOCK_DELAY_SCALE = process.env.CRAFTORIO_MOCK_DELAY_SCALE || '0.05';

const MIN = 60e3;
const TEST_LOG = 'not ok 3 - adds two numbers\nAssertionError [ERR_ASSERTION]: Expected values to be strictly equal:\n2 !== 3';
const WORKFLOW = `
apiVersion: craftorio/v1
kind: Workflow
metadata: { name: fixture-ci-wait-646 }
inputs:
  base_branch: { type: string, default: main }
  mode: { type: string, default: remote }
  ci: { type: string, default: pr+release }
  issue: { type: string, default: "" }
  task: { type: string, default: "the task" }
  parent_pr: { type: string, default: "" }
  parent_branch: { type: string, default: "" }
orchestrator:
  supervisor: { enabled: false, on_call: false }
agents:
  ci_pusher: { provider: claude, model: mock-model, session: handoff }
  developer: { provider: claude, model: mock-model, session: handoff }
steps:
  - { id: ci, fragment: pr-pipeline, agent: ci_pusher }
  - { id: ci_failed, fragment: pr-pipeline }
  - { id: pr_monitor, fragment: pr-pipeline }
`;

// one read of the checks, as each platform answers it. `unit` is the check that runs, fails or passes
const PLATFORMS = {
  GitHub: {
    url: 'https://github.com/acme/app/pull/42',
    snapshot(head, unit) {
      const check = { running: { status: 'IN_PROGRESS' }, failed: { status: 'COMPLETED', conclusion: 'FAILURE' }, passed: { status: 'COMPLETED', conclusion: 'SUCCESS' } }[unit];
      const pr = {
        state: 'OPEN', mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', headRefOid: head, baseRefName: 'main', baseRefOid: 'b1', comments: [], reviews: [],
        statusCheckRollup: [{ __typename: 'CheckRun', name: 'lint', status: 'COMPLETED', conclusion: 'SUCCESS' }, { __typename: 'CheckRun', name: 'unit', ...check }],
      };
      return githubSnapshot({ pr, logs: { unit: TEST_LOG } });
    },
  },
  GitLab: {
    url: 'https://gitlab.com/acme/app/-/merge_requests/42',
    snapshot(head, unit) {
      const mr = { state: 'opened', sha: head, target_branch: 'main', diff_refs: { start_sha: 'b1' }, detailed_merge_status: 'mergeable', has_conflicts: false };
      const jobs = [{ id: 1, name: 'lint', status: 'success' }, { id: 2, name: 'unit', status: { running: 'running', failed: 'failed', passed: 'success' }[unit] }];
      return gitlabSnapshot({ mr, jobs, logs: { unit: TEST_LOG } });
    },
  },
};
const STATE = { running: ['pending', '1 of 2 checks still running'], failed: ['failed', 'checks failed: unit'], passed: ['passed', 'all 2 checks passed'] };

// `unitAt({ minutes, fixes })` → the state of the check `unit` at that minute of the run, after that many corrections
// of the developer (each one is a new head). `every`: the minutes between two reads. `answer(gate, run)`: the person's
// answer to the first ci_failed; a second one is rejected, so a run that asks again ends.
async function runCi(t, { platform, unitAt, ciStatus, every = 20, answer = null }) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-11T12:00:00Z') });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runs-646-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const file = path.join(dir, 'wf.yaml');
  fs.writeFileSync(file, WORKFLOW);
  const { url, snapshot } = PLATFORMS[platform];
  const started = Date.now();
  const events = [];
  const sent = (step) => events.filter((e) => e.type === 'session.message_sent' && e.step_id === step);
  const run = new WorkflowRun({
    file, inputs: {}, mock: true, runsDir: path.join(dir, 'runs'), skillsDirs: [],
    mockSequences: { ci_status: ciStatus, failure_class: ['code'] },
    probe: async (args) => {
      if (args.probe === 'pr_monitor') return { state: 'merged', detail: 'merged' };
      assert.equal(args.target, url);
      t.mock.timers.tick(every * MIN);
      const fixes = sent('ci:delegate').length;
      const unit = unitAt({ minutes: (Date.now() - started) / MIN, fixes });
      const [state, detail] = STATE[unit];
      return { state, detail, head: `a${fixes + 1}`, snapshot: snapshot(`a${fixes + 1}`, unit) };
    },
  });
  const gates = [];
  run.on('event', (ev) => {
    events.push(ev);
    // the mock agent always answers GitHub's URL: the platform under test instead
    if (ev.type === 'step.finished' && ev.step_id === 'ci') run.ctx.steps.ci.output.pr_url = url;
    if (ev.type !== 'approval.requested') return;
    gates.push(ev);
    setImmediate(() => {
      if (gates.length === 1 && answer) answer(ev, run);
      else run.resolveApproval(ev.approval_id, ev.choices ? ev.choices.at(-1).id : false);
    });
  });
  await run.start();
  return { gates, sent, minutes: (Date.now() - started) / MIN, finished: events.find((e) => e.type === 'workflow.finished') };
}

const askedAbout = (gates) => gates.map((g) => g.message).join('\n---\n');

for (const platform of Object.keys(PLATFORMS)) {
  test(`#646 ${platform}: checks that take three hours are waited for, with no question and no agent`, { timeout: 60000 }, async (t) => {
    const { gates, sent, minutes, finished } = await runCi(t, {
      platform, ciStatus: ['pending'],
      unitAt: (now) => (now.minutes < 180 ? 'running' : 'passed'),
    });
    assert.equal(gates.length, 0, `nothing is red, so nothing is asked; after ${minutes} min the run asked: ${askedAbout(gates)}`);
    assert.equal(finished.status, 'success', finished.error);
    assert.ok(minutes >= 180, `the run waited for the checks (${minutes} min)`);
    assert.equal(sent('ci').length, 1, 'the agent opened the pull request and was not called to wait');
  });

  test(`#646 ${platform}: a correction pushed at the end of the hour is waited for, never asked about the old red`, { timeout: 60000 }, async (t) => {
    const { gates, sent, finished } = await runCi(t, {
      platform, ciStatus: ['pending', 'failed'], every: 10,
      // red at minute 50, the correction pushed then; its own checks end 40 minutes later
      unitAt: ({ minutes, fixes }) => (fixes ? (minutes < 90 ? 'running' : 'passed') : minutes < 50 ? 'running' : 'failed'),
    });
    assert.equal(sent('ci:delegate').length, 1, 'the red went to the developer once');
    assert.equal(gates.length, 0, `the correction's checks still run; the run asked: ${askedAbout(gates)}`);
    assert.equal(finished.status, 'success', finished.error);
  });

  test(`#646 ${platform}: an instruction given after the fifth correction reaches the developer`, { timeout: 60000 }, async (t) => {
    const INSTRUCTION = 'The rounding is wrong: use Math.trunc in src/add.js';
    const { gates, sent, finished } = await runCi(t, {
      platform, every: 1,
      ciStatus: ['pending', ...Array(20).fill('failed')],
      // every correction of the developer's own stays red; the one that follows the instruction passes
      unitAt: ({ fixes }) => (fixes > 5 ? 'passed' : 'failed'),
      // the gate's answer that takes a text ("correct it like this"), else its Approve with the text
      answer: (gate, run) => run.resolveApproval(gate.approval_id, gate.choices?.find((c) => c.feedback_required)?.id ?? true, 'user', INSTRUCTION),
    });
    const fixes = sent('ci:delegate');
    assert.ok(gates.length >= 1, 'the limit of five corrections still asks the person');
    assert.equal(fixes.slice(0, 5).some((e) => e.prompt.includes(INSTRUCTION)), false, 'five corrections came before the question');
    const given = [...fixes.slice(5), ...sent('ci_failed:delegate')];
    assert.equal(given.some((e) => e.prompt.includes(INSTRUCTION)), true, `the developer was called with the person's text; corrections: ${fixes.length}, questions: ${gates.length}`);
    assert.equal(finished.status, 'success', finished.error);
  });
}
