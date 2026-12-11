// #573 A run does not push to the remote unless the project turned it on. Acceptance tests written before the code.
//
// Seams: the bundled workflows (loadWorkflow), the project's `project: true` inputs of a kind
// (resolveProjectInputs, what the engine's seed-runs.js and the Start panel both use) over the project record the
// service saves (projects:create / projects:update / projects:list), and the push_main step run on a fake run
// (methods.runPushBaseStep, the machine's push being the boundary).
//
// Contract chosen here (the issue names the behaviour, not the names):
// - every workflow that can push (feature, fix, chore, deps, security, style, revert, sync-fork) has a push_main step
//   whose push follows the project's choice; nothing saved → merged into the local base, nothing pushed;
// - the choice is one for the whole project: a value saved where it is saved today (Feature's workflow parameter
//   `push_after_merge`, project.workflowInputs.feature) applies to every workflow, also when the record was written
//   before this change;
// - a run that kept the merge local says the change is on the person's computer, not sent, and names the Push action;
// - onboarding.why_lands_local no longer says the base is pushed as the last step.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { methods } = require('../../engine/run/machine-steps');
const { loadWorkflow } = require('../../engine/workflow');
const { resolveProjectInputs } = require('../../domains/project/project-run-defaults');

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const WORKFLOWS = ['feature', 'fix', 'chore', 'deps', 'security', 'style', 'revert', 'sync-fork'];
const workflow = (name) => loadWorkflow(path.join(ROOT, 'workflows', `${name}.yaml`));

// the run's inputs: the workflow's defaults, the project's `project: true` values over them, then the run's own
function runInputs(name, project = {}, run = {}) {
  const wf = workflow(name);
  const defaults = Object.fromEntries(Object.entries(wf.inputs || {}).filter(([, d]) => d && d.default !== undefined).map(([k, d]) => [k, d.default]));
  const { values } = resolveProjectInputs({ workflow: wf, kind: name, repository: {}, detected: {}, project, run });
  return { wf, inputs: { ...defaults, ...values, ...run } };
}

function fakeRun(inputs) {
  const calls = [];
  return {
    calls,
    run: Object.assign(Object.create(methods), {
      worktree: { repo: '/x/repo', base: 'main' },
      ctx: { local_merge: { merged: true, base: 'main' }, inputs, steps: {}, vars: {} },
      issues: [],
      machine: { simulated: false, pushBase: async (a) => { calls.push(a); return { pushed: true, how: 'push', commits: ['abc'], target: 'origin' }; } },
      emitEvent: () => {},
    }),
  };
}

async function pushMain(name, project, run) {
  const { wf, inputs } = runInputs(name, project, run);
  const step = wf.steps.find((s) => s.id === 'push_main');
  assert.ok(step, `${name}.yaml has a push_main step`);
  const f = fakeRun(inputs);
  const out = await methods.runPushBaseStep.call(f.run, step);
  return { pushed: out.pushed === true, machinePushes: f.calls.length, summary: String(out.summary || '') };
}

// ---- off by default, on when the project says so ----

for (const name of WORKFLOWS) {
  test(`#573 ${name}: with nothing saved, a Local run merges into the local base and pushes nothing`, async () => {
    const r = await pushMain(name, {});
    assert.deepEqual([r.pushed, r.machinePushes], [false, 0]);
  });

  test(`#573 ${name}: the project's choice "yes" (saved as Feature's push_after_merge) pushes the local base`, async () => {
    const r = await pushMain(name, { workflowInputs: { feature: { push_after_merge: 'yes' } } });
    assert.deepEqual([r.pushed, r.machinePushes], [true, 1]);
  });

  test(`#573 ${name}: the project's choice "no" keeps the merge local`, async () => {
    const r = await pushMain(name, { workflowInputs: { feature: { push_after_merge: 'no' } } });
    assert.deepEqual([r.pushed, r.machinePushes], [false, 0]);
  });
}

test('#573 the push setting is a project parameter of every workflow that can push, off by default', () => {
  const seen = WORKFLOWS.map((name) => {
    const def = workflow(name).inputs?.push_after_merge;
    return [name, def?.project === true, def?.default];
  });
  assert.deepEqual(seen, WORKFLOWS.map((name) => [name, true, 'no']));
});

// ---- the person knows it stayed local ----

test('#573 a run that kept the merge local says the change is on this computer, not sent, and names the Push action', async () => {
  const r = await pushMain('feature', {});
  assert.match(r.summary, /computer|machine/i);
  assert.match(r.summary, /not (been )?(pushed|sent)/i);
  assert.match(r.summary, /\bPush\b/);
});

test('#573 onboarding.why_lands_local no longer says the base is pushed as the last step', () => {
  for (const lang of ['en', 'pt-BR']) {
    const text = JSON.parse(fs.readFileSync(path.join(ROOT, 'packages', 'shared', 'i18n', `${lang}.json`), 'utf8'))['onboarding.why_lands_local'];
    assert.equal(typeof text, 'string', lang);
    assert.doesNotMatch(text, /pushed as the last step|enviad[ao] como último passo|é enviad[ao] no final/i, lang);
  }
});

// ---- one choice for the whole project, through the service ----

async function serviceProject(t) {
  const { makeService } = require('../service/helpers');
  const { service, api } = makeService(t);
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'project-573-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const p = await api['projects:create']({ name: 'Push573', folder });
  return { service, api, p };
}
const listed = async (api, id) => (await api['projects:list']()).find((x) => x.id === id);

test('#573 setting the push once (Feature\'s parameter) is enough: every workflow of the project pushes', async (t) => {
  const { api, p } = await serviceProject(t);
  await api['projects:update']({ id: p.id, patch: { workflowInputs: { feature: { push_after_merge: 'yes' } } } });
  const record = await listed(api, p.id);
  const pushes = [];
  for (const name of WORKFLOWS) pushes.push([name, (await pushMain(name, record)).pushed]);
  assert.deepEqual(pushes, WORKFLOWS.map((name) => [name, true]));
});

test('#573 a push value saved for Feature before this change is kept and becomes the project\'s', async (t) => {
  const { service, api, p } = await serviceProject(t);
  const file = path.join(service.workspace().projects, `${p.id}.json`);
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify({ ...saved, workflowInputs: { feature: { push_after_merge: 'yes' } } }, null, 2));
  const record = await listed(api, p.id);
  const pushes = [];
  for (const name of ['feature', 'fix', 'chore']) pushes.push([name, (await pushMain(name, record)).pushed]);
  assert.deepEqual(pushes, [['feature', true], ['fix', true], ['chore', true]]);
});

test('#573 a project with nothing saved keeps every workflow\'s merge local', async (t) => {
  const { api, p } = await serviceProject(t);
  const record = await listed(api, p.id);
  const pushes = [];
  for (const name of WORKFLOWS) pushes.push([name, (await pushMain(name, record)).pushed]);
  assert.deepEqual(pushes, WORKFLOWS.map((name) => [name, false]));
});
