// #611 where an urgent fix of a two-branch project starts in Remote and Fork modes, through run:start (mock runs, a
// fixture with fix.yaml's inputs): from production, brought to the work branch, the log saying two pull requests;
// a common fix and a one-branch project start as before.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeService, until } = require('./helpers');

const FIXTURE = `apiVersion: craftorio/v1
kind: Workflow
metadata:
  name: fixture-611
inputs:
  task: { type: string, default: "" }
  base_branch: { type: string, default: "main" }
  production_branch: { type: string, default: "" }
  work_branch: { type: string, default: "" }
  hotfix: { type: boolean, default: false }
  mode: { type: string, enum: [local, remote, fork], default: local }
agents:
  a: { provider: claude, model: m, session: ephemeral }
steps:
  - id: work
    agent: a
    prompt: "{{ inputs.task }} from {{ inputs.base_branch }}"
`;

// the started inputs and log lines of a mock run of the fixture; patch: the project's settings
async function startFix(t, patch, inputs) {
  const { service, api } = makeService(t);
  fs.writeFileSync(path.join(service.workspace().workflows, 'fixture-611.yaml'), FIXTURE);
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'hotfix-611-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const p = await api['projects:create']({ name: 'Hotfix611', folder });
  if (patch) await api['projects:update']({ id: p.id, patch });
  const events = [];
  const onEv = (ev) => events.push(ev);
  service.events.on('run:event', onEv);
  t.after(() => service.events.off('run:event', onEv));
  const { runId } = await api['run:start']({ file: 'fixture-611.yaml', inputs: { task: 'Fix the crash', ...inputs }, mock: true, projectId: p.id, workspace: true });
  await until(() => events.some((e) => e.run_id === runId && e.type === 'workflow.finished'));
  const mine = events.filter((e) => e.run_id === runId);
  return {
    inputs: mine.find((e) => e.type === 'workflow.started')?.inputs || {},
    log: mine.filter((e) => e.type === 'log').map((e) => String(e.message || '')),
  };
}

const TWO = { runDefaults: { base_branch: 'hml' }, productionBranch: 'prod' };
const TWO_PRS = /two (pull|merge) requests/i;

// Fork: in a simulated run nothing refuses a PR to the original's production branch, so it starts as Remote
for (const mode of ['remote', 'fork']) {
  test(`#611 a ${mode} hotfix of a two-branch project starts from production, is brought to the work branch, and the log says two pull requests`, async (t) => {
    const { inputs, log } = await startFix(t, TWO, { hotfix: true, mode });
    assert.equal(inputs.base_branch, 'prod', 'the fix starts from production and its first PR goes there');
    assert.equal(inputs.work_branch, 'hml', 'then it is brought to the work branch');
    assert.ok(log.some((l) => l.includes('prod') && l.includes('hml') && TWO_PRS.test(l)), `a log line names prod, hml and the two pull requests: ${log.join(' | ')}`);
  });
}

test('#611 a fork hotfix says at the start that its first pull request goes to the original\'s production branch', async (t) => {
  const { log } = await startFix(t, TWO, { hotfix: true, mode: 'fork' });
  assert.ok(log.some((l) => /original's prod/.test(l)), `a log line names the original's prod: ${log.join(' | ')}`);
});

test('#611 a common remote fix of a two-branch project starts from the work branch, with one pull request', async (t) => {
  const { inputs, log } = await startFix(t, TWO, { mode: 'remote' });
  assert.equal(inputs.base_branch, 'hml');
  assert.ok(!inputs.work_branch, `work_branch: ${JSON.stringify(inputs.work_branch)}`);
  assert.equal(log.filter((l) => TWO_PRS.test(l)).length, 0, `no "two pull requests" line: ${log.join(' | ')}`);
});

test('#611 a remote hotfix of a one-branch project starts as today', async (t) => {
  const { inputs } = await startFix(t, { runDefaults: { base_branch: 'trunk' } }, { hotfix: true, mode: 'remote' });
  assert.equal(inputs.base_branch, 'trunk');
  assert.ok(!inputs.work_branch, `work_branch: ${JSON.stringify(inputs.work_branch)}`);
});
