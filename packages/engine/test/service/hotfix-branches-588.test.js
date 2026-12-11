// #588 where a hotfix of a two-branch project starts: through the run:start channel (withProjectDefaults), mock
// runs only. Local mode: base_branch becomes the production branch and work_branch the work branch (the fix is
// brought there); Remote and Fork modes keep the work branch and the log says so; a common fix, or a project with
// one branch, starts as today. The workflow is a fixture with fix.yaml's inputs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeService, until } = require('./helpers');

const FIXTURE = `apiVersion: craftorio/v1
kind: Workflow
metadata:
  name: fixture-588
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

// the started inputs and log lines of a mock run of the fixture; patch: the project's settings; prepare(service,
// project, folder): what the workspace or the folder hold before the start
async function startFix(t, patch, inputs, prepare = null) {
  const { service, api } = makeService(t);
  fs.writeFileSync(path.join(service.workspace().workflows, 'fixture-588.yaml'), FIXTURE);
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'hotfix-588-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const p = await api['projects:create']({ name: 'Hotfix588', folder });
  if (patch) await api['projects:update']({ id: p.id, patch });
  if (prepare) prepare(service, p, folder);
  const events = [];
  const onEv = (ev) => events.push(ev);
  service.events.on('run:event', onEv);
  t.after(() => service.events.off('run:event', onEv));
  const { runId } = await api['run:start']({ file: 'fixture-588.yaml', inputs: { task: 'Fix the crash', ...inputs }, mock: true, projectId: p.id, workspace: true });
  await until(() => events.some((e) => e.run_id === runId && e.type === 'workflow.finished'));
  const mine = events.filter((e) => e.run_id === runId);
  return {
    inputs: mine.find((e) => e.type === 'workflow.started')?.inputs || {},
    log: mine.filter((e) => e.type === 'log').map((e) => String(e.message || '')),
  };
}

const TWO = { runDefaults: { base_branch: 'hml' }, productionBranch: 'prod' };

test('#588 a Local hotfix of a two-branch project starts from production and is brought to the work branch', async (t) => {
  const { inputs, log } = await startFix(t, TWO, { hotfix: true, mode: 'local' });
  assert.equal(inputs.base_branch, 'prod');
  assert.equal(inputs.work_branch, 'hml');
  assert.ok(log.some((l) => /prod/.test(l) && /hml/.test(l)), `the log names both branches: ${log.join(' | ')}`);
});

test('#588 a common fix of a two-branch project starts from the work branch', async (t) => {
  const { inputs } = await startFix(t, TWO, { mode: 'local' });
  assert.equal(inputs.base_branch, 'hml');
  assert.ok(!inputs.work_branch, `work_branch: ${JSON.stringify(inputs.work_branch)}`);
});

for (const mode of ['remote', 'fork']) {
  test(`#588 a hotfix in ${mode} mode keeps the work branch and the log says so`, async (t) => {
    const { inputs, log } = await startFix(t, TWO, { hotfix: true, mode });
    assert.equal(inputs.base_branch, 'hml');
    assert.ok(!inputs.work_branch, `work_branch: ${JSON.stringify(inputs.work_branch)}`);
    assert.ok(log.some((l) => l.includes(mode) && l.includes('hml')), `a log line about the ${mode} hotfix: ${log.join(' | ')}`);
  });
}

// a git repository on `main` (its default branch) and a saved ways-of-working analysis (#581) whose git read says
// the work enters `hml`: the project's Base branch setting stays empty
function savedWorkProfile(service, project, folder) {
  const { execFileSync } = require('child_process');
  const g = (...args) => execFileSync('git', args, { cwd: folder, stdio: 'pipe' });
  g('init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(folder, 'a.txt'), 'a\n');
  g('add', 'a.txt');
  g('-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'init');
  const dir = path.join(service.workspace().root, 'architecture', project.id, 'seeds', 'ways-of-working', '2026-12-10T10-00-00');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify({ at: '2026-12-10T10:00:00Z', source: 'oracle', git: { baseBranch: 'hml', releaseBranch: 'main' } }));
  fs.writeFileSync(path.join(dir, 'model.json'), JSON.stringify({ profile: { mode: 'local', baseBranch: 'hml' } }));
  fs.writeFileSync(path.join(dir, 'result.html'), '<p>profile</p>');
}

test('#588 a Local hotfix whose work branch comes from the saved analysis (Base branch empty) starts from production', async (t) => {
  const { inputs } = await startFix(t, { productionBranch: 'main' }, { hotfix: true, mode: 'local' }, savedWorkProfile);
  assert.equal(inputs.base_branch, 'main', 'the hotfix starts from the production branch');
  assert.equal(inputs.work_branch, 'hml', 'and is brought to the work branch the analysis found');
});

test('#588 a common fix whose work branch comes from the saved analysis starts from that work branch', async (t) => {
  const { inputs } = await startFix(t, { productionBranch: 'main' }, { mode: 'local' }, savedWorkProfile);
  assert.equal(inputs.base_branch, 'hml');
});

test('#588 a hotfix of a one-branch project starts as today', async (t) => {
  const { inputs } = await startFix(t, { runDefaults: { base_branch: 'trunk' } }, { hotfix: true, mode: 'local' });
  assert.equal(inputs.base_branch, 'trunk');
  assert.ok(!inputs.work_branch, `work_branch: ${JSON.stringify(inputs.work_branch)}`);
});
