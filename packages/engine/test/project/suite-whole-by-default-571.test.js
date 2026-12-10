// #571 (acceptance tests written before the code): new and imported projects run the whole test
// suite by default, unit and E2E; selecting tests is an option a project turns on with a saved
// setting, never because a map file (modules.json, e2e-suites.json) was found. Craftorio itself keeps
// its selection (`module` and `changed`), in its versioned manifest.
//
// Seams:
// - loadWorkflow on workflows/{feature,fix,refactor,chore}.yaml (the inputs' defaults and options) and
//   render on feature.yaml's e2e command;
// - runDefaultsWith (packages/engine/domains/project/project-run-defaults.js): what an imported project gets;
// - resolveProjectInputs (@craftorio/shared/run-inputs): a run's project inputs from the saved settings,
//   the repository's manifest, the detected defaults and the workflow's default;
// - readManifest(ROOT) (project-manifest.js): this repository's own .craftorio/project.yaml.
//
// Assumptions: the whole E2E suite is the value `full` of `e2e_selection`; both inputs become project
// settings (`project: true`), the only way a saved value can be kept per project; Craftorio's own
// selection is versioned in its manifest's kinds (feature: module + changed, fix: module).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadWorkflow, render } = require('../../engine/workflow');
const { runDefaultsWith } = require('../../domains/project/project-run-defaults');
const { resolveProjectInputs } = require('@craftorio/shared/run-inputs');

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const workflow = (name) => loadWorkflow(path.join(ROOT, 'workflows', `${name}.yaml`));
const DEV_WORKFLOWS = ['feature', 'fix', 'refactor', 'chore'];

const json = (v) => JSON.stringify(v, null, 2);
// a web app with a Playwright suite (E2E on), imported as is
const IMPORTED = {
  'package.json': json({ name: 'shop', scripts: { test: 'node --test', 'test:e2e': 'playwright test' }, dependencies: { react: '^19.0.0', 'react-dom': '^19.0.0' }, devDependencies: { '@playwright/test': '^1.50.0', vite: '^6.0.0' } }),
  'web/index.html': '<!doctype html><div id="root"></div>\n',
  'web/src/App.jsx': 'export default function App() { return <h1>Shop</h1>; }\n',
  'playwright.config.js': 'module.exports = {};\n',
  'features/steps/shop.steps.js': '// steps\n',
};
// the maps a selection would rest on
const MAPS = {
  'e2e-suites.json': json({ suites: [{ front: 'web', suite: 'cart', folder: 'features/cart', sources: ['web/src/cart/**'] }] }),
  'modules.json': json({ modules: [{ id: 'cart', paths: ['web/src/cart/**'] }] }),
  'packages/engine/modules.json': json({ modules: [{ id: 'cart', paths: ['web/src/cart/**'] }] }),
};

function folderWith(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whole-by-default-571-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), content);
  }
  return dir;
}

const detectedFor = (folder, project = {}) => runDefaultsWith({ project: { id: 'shop', folder, ...project }, profile: { mode: 'local', tests: 'unit+e2e', languages: ['js'] }, defaultBranch: 'main' });

// the values a feature run of an imported project gets: nothing saved, nothing in a manifest
function importedRun(folder, { project = {}, repository = {} } = {}) {
  const detected = detectedFor(folder, project);
  return resolveProjectInputs({ workflow: workflow('feature'), kind: 'feature', repository, detected, project: { id: 'shop', folder, ...project } }).values;
}

function e2eCommand(inputs) {
  const e2e = workflow('feature').steps.find((s) => s.id === 'e2e');
  assert.equal(Boolean(e2e), true, 'feature.yaml has an e2e step');
  return render(String(e2e.command || ''), { inputs });
}

const ISSUE = 'https://github.com/acme/shop/issues/12';

// ---- the workflows' defaults ---------------------------------------------------------------------------

for (const name of DEV_WORKFLOWS) {
  test(`#571 ${name}.yaml: suite_scope runs the whole suite by default; module and affected stay as options`, () => {
    const input = workflow(name).inputs?.suite_scope;
    assert.equal(Boolean(input), true, `${name}.yaml has a suite_scope input`);
    assert.equal(input.default, 'full');
    for (const v of ['full', 'module', 'affected']) assert.equal(Array.isArray(input.enum) && input.enum.includes(v), true, `${name}.yaml suite_scope offers ${v}: ${JSON.stringify(input.enum)}`);
  });

  test(`#571 ${name}.yaml: suite_scope is a project setting (a saved choice is kept per project)`, () => {
    assert.equal(workflow(name).inputs?.suite_scope?.project, true);
  });
}

test('#571 feature.yaml: e2e_selection gains `full` and it is the default; changed and smoke stay as options', () => {
  const input = workflow('feature').inputs?.e2e_selection;
  assert.equal(Boolean(input), true, 'feature.yaml has an e2e_selection input');
  assert.equal(input.default, 'full');
  for (const v of ['full', 'changed', 'smoke']) assert.equal(Array.isArray(input.enum) && input.enum.includes(v), true, `e2e_selection offers ${v}: ${JSON.stringify(input.enum)}`);
  assert.equal(Boolean(input.options?.full), true, `the whole suite has a label: ${JSON.stringify(input.options)}`);
});

test('#571 feature.yaml: e2e_selection full runs the project\'s E2E command with no --changed and no --grep', () => {
  const command = e2eCommand({ issue: ISSUE, issues: [ISSUE], e2e_tests: 'write_and_run', base_branch: 'main', e2e_selection: 'full', e2e_command: 'npm run test:e2e' });
  assert.match(command, /npm run test:e2e/, command);
  assert.doesNotMatch(command, /--changed/, command);
  assert.doesNotMatch(command, /--grep/, command);
});

test('#571 feature.yaml: e2e_selection changed keeps its filter (--changed <base> and the issue/@smoke grep)', () => {
  const command = e2eCommand({ issue: ISSUE, issues: [ISSUE], e2e_tests: 'write_and_run', base_branch: 'main', e2e_selection: 'changed' });
  assert.match(command, /--changed\s+["']?main["']?(\s|$)/, command);
  assert.match(command, /--grep/, command);
});

test('#571 feature.yaml: e2e_selection smoke keeps its filter (the issue/@smoke grep, no --changed)', () => {
  const command = e2eCommand({ issue: ISSUE, issues: [ISSUE], e2e_tests: 'write_and_run', base_branch: 'main', e2e_selection: 'smoke' });
  assert.doesNotMatch(command, /--changed/, command);
  assert.match(command, /--grep\s+"[^"]*@smoke/, command);
});

// ---- what an imported project gets ---------------------------------------------------------------------

test('#571 an imported project with no map runs the whole suite, unit and E2E', (t) => {
  const folder = folderWith(t, IMPORTED);
  const d = detectedFor(folder);
  assert.equal(d.e2e_tests, 'write_and_run');
  assert.equal(d.e2e_selection, 'full');
  assert.equal(['module', 'affected'].includes(d.suite_scope), false, `no unit selection detected: ${d.suite_scope}`);
  const v = importedRun(folder);
  assert.equal(v.suite_scope, 'full');
  assert.equal(v.e2e_selection, 'full');
});

test('#571 a map found in a project (e2e-suites.json, modules.json) does not turn a selection on', (t) => {
  const folder = folderWith(t, { ...IMPORTED, ...MAPS });
  const d = detectedFor(folder);
  assert.equal(d.e2e_selection, 'full');
  assert.equal(['module', 'affected'].includes(d.suite_scope), false, `no unit selection detected: ${d.suite_scope}`);
  const v = importedRun(folder);
  assert.equal(v.suite_scope, 'full');
  assert.equal(v.e2e_selection, 'full');
});

test('#571 a project with no folder yet runs the whole E2E suite', () => {
  const d = runDefaultsWith({ project: { id: 'empty' }, profile: null, defaultBranch: 'main' });
  assert.equal(d.e2e_selection, 'full');
});

// ---- a saved selection is respected ----------------------------------------------------------------

test('#571 a saved selection is respected (the project\'s saved inputs of the kind)', (t) => {
  const folder = folderWith(t, { ...IMPORTED, ...MAPS });
  const v = importedRun(folder, { project: { workflowInputs: { feature: { suite_scope: 'affected', e2e_selection: 'smoke' } } } });
  assert.equal(v.suite_scope, 'affected');
  assert.equal(v.e2e_selection, 'smoke');
});

test('#571 a saved selection in the project\'s run defaults is respected', (t) => {
  const folder = folderWith(t, { ...IMPORTED, ...MAPS });
  const v = importedRun(folder, { project: { runDefaults: { suite_scope: 'module', e2e_selection: 'changed' } } });
  assert.equal(v.suite_scope, 'module');
  assert.equal(v.e2e_selection, 'changed');
});

test('#571 a saved whole suite stays whole even with the maps present', (t) => {
  const folder = folderWith(t, { ...IMPORTED, ...MAPS });
  const v = importedRun(folder, { project: { workflowInputs: { feature: { suite_scope: 'full', e2e_selection: 'full' } } } });
  assert.equal(v.suite_scope, 'full');
  assert.equal(v.e2e_selection, 'full');
});

test('#571 a selection a repository versions in its manifest is respected', (t) => {
  const folder = folderWith(t, IMPORTED);
  const v = importedRun(folder, { repository: { feature: { name: 'feature', inputs: { suite_scope: 'module', e2e_selection: 'changed' } } } });
  assert.equal(v.suite_scope, 'module');
  assert.equal(v.e2e_selection, 'changed');
});

// ---- Craftorio keeps its selection ---------------------------------------------------------------

const ownManifest = () => require('../../domains/project/project-manifest').readManifest(ROOT);

test('#571 Craftorio\'s own manifest says module and changed for its feature runs', () => {
  const m = ownManifest();
  assert.deepEqual(m.errors, []);
  const inputs = m.kinds?.feature?.inputs || {};
  assert.equal(inputs.suite_scope, 'module');
  assert.equal(inputs.e2e_selection, 'changed');
});

test('#571 Craftorio\'s own feature runs resolve to module and changed', () => {
  const m = ownManifest();
  const { values, origins } = resolveProjectInputs({ workflow: workflow('feature'), kind: 'feature', repository: m.kinds, detected: detectedFor(ROOT), project: { id: 'craftorio', folder: ROOT } });
  assert.equal(values.suite_scope, 'module');
  assert.equal(values.e2e_selection, 'changed');
  assert.equal(origins.suite_scope, 'repository');
  assert.equal(origins.e2e_selection, 'repository');
});

for (const kind of ['fix', 'chore', 'refactor']) {
  test(`#571 Craftorio's own ${kind} runs keep selecting by module`, () => {
    const m = ownManifest();
    const { values, origins } = resolveProjectInputs({ workflow: workflow(kind), kind, repository: m.kinds, detected: detectedFor(ROOT), project: { id: 'craftorio', folder: ROOT } });
    assert.equal(values.suite_scope, 'module');
    assert.equal(origins.suite_scope, 'repository');
  });
}

// the kind a run's workflow file serves is what picks the repository's kinds.<kind> inputs at run start
const { kindOfFile } = require('@craftorio/shared/default-workflow');

for (const kind of ['chore', 'refactor']) {
  test(`#571 ${kind}.yaml is the workflow of the ${kind} kind (its manifest inputs reach its runs)`, () => {
    assert.equal(kindOfFile({ id: 'p1' }, null, `${kind}.yaml`), kind);
    assert.equal(kindOfFile({ id: 'craftorio' }, ownManifest(), `${kind}.yaml`), kind);
  });
}

test('#571 the kinds of the other workflow files are unchanged', () => {
  assert.equal(kindOfFile({ id: 'p1' }, null, 'feature.yaml'), 'feature');
  assert.equal(kindOfFile({ id: 'p1' }, null, 'fix.yaml'), 'fix');
  assert.equal(kindOfFile({ id: 'p1' }, null, 'release.yaml'), 'release');
  assert.equal(kindOfFile({ id: 'p1' }, null, 'write-doc.yaml'), null);
});

// ---- the whole E2E suite runs on every run that reaches it -------------------------------------------

// every transition of feature.yaml that enters the e2e step from the run's path (the healer's
// reruns, which go back to e2e from inside it, are not entries), with the step it leaves
function e2eTransitions() {
  return workflow('feature').steps.filter((s) => s.id !== 'heal' && s.id !== 'e2e')
    .flatMap((s) => (s.transitions || []).filter((tr) => tr.goto === 'e2e').map((tr) => ({ step: s.id, when: tr.when })));
}

// what each transition's own leading condition needs to hold (approved review, green suite, a red outside the change)
const CONTEXT = {
  output: { status: 'pass', results: { reviewer: { verdict: 'approved' } }, in_change: 0 },
  approved: true,
  vars: {},
  steps: { acceptance_tests: { output: { e2e_scope: 'none' } } },
};
const ctxFor = (tr, e2e_selection) => {
  const output = /output\.status == 'fail'/.test(tr.when) ? { ...CONTEXT.output, status: 'fail' } : CONTEXT.output;
  return { ...CONTEXT, output, inputs: { e2e_tests: 'write_and_run', e2e_selection, suite_red_outside_change: 'continue', base_branch: 'main' } };
};

test('#571 feature.yaml: four transitions lead to the e2e step', () => {
  assert.equal(e2eTransitions().length, 4, JSON.stringify(e2eTransitions().map((t) => t.step)));
});

test('#571 feature.yaml: with e2e_selection full, every transition to e2e enters it even when the issue has no scenario (e2e_scope none)', () => {
  const { evalExpr } = require('../../engine/workflow');
  for (const tr of e2eTransitions()) {
    assert.equal(Boolean(evalExpr(tr.when, ctxFor(tr, 'full'))), true, `${tr.step} → e2e with full: ${tr.when}`);
  }
});

test('#571 feature.yaml: with e2e_selection smoke and no scenario, no transition enters e2e', () => {
  const { evalExpr } = require('../../engine/workflow');
  for (const tr of e2eTransitions()) {
    assert.equal(Boolean(evalExpr(tr.when, ctxFor(tr, 'smoke'))), false, `${tr.step} → e2e with smoke: ${tr.when}`);
  }
});

test('#571 feature.yaml: e2e tests off never enter e2e, even with full', () => {
  const { evalExpr } = require('../../engine/workflow');
  for (const tr of e2eTransitions()) {
    const ctx = ctxFor(tr, 'full');
    assert.equal(Boolean(evalExpr(tr.when, { ...ctx, inputs: { ...ctx.inputs, e2e_tests: 'off' } })), false, `${tr.step} → e2e with e2e off: ${tr.when}`);
  }
});
