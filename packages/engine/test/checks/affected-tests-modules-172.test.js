// #175 (step 3 of #172, acceptance tests written before the code): a run's suite selects tests by module.
// Owner's decision (2026-11-29): a run tests the changed modules' own tests and their direct consumers'
// tests; the whole suite runs at release and at night.
//
// Seams:
// - affectedTests({ root, base, scope: 'module' }) of packages/engine/engine/affected-tests.js over a real
//   git repository (the selection, its mode and the reason per file);
// - scripts/affected-tests.js --scope module (the CLI);
// - WorkflowRun.prototype.suiteRound with a suite step `scope: module`, the real machine and selection,
//   and a stubbed child-process boundary (as suite-guards-slow-736.test.js);
// - loadWorkflow on workflows/feature.yaml and workflows/release.yaml.
//
// Contract assumed for the developer (the module map of #173 has not landed yet):
// - The map is `packages/engine/modules.json`: { "modules": { "<name>": { "layer": <n>, "paths": [...] } } },
//   each path relative to packages/engine, a folder ending in "/" (or a file); `shared` is "../shared/".
// - A module's own tests are the files under packages/engine/test/<module>/ (the owner rule of #174).
// - A module's direct consumers are the modules whose source files require one of its files directly.
// - The module selection returns mode 'module'; each reason names the module ("module backlog") or the
//   consumer relation ("consumer of backlog: po"); a changed test file keeps the reason "changed".
// - Fallbacks: a shared root (modules.json included) → mode 'all'; no modules.json or a changed source file
//   in no module → today's selection (mode 'affected').
// - The engine adds the repository guards (test/guards.json) to a module round as to an affected one, and
//   a `scope: module` step never runs the whole suite (nor its whole_command) as its final round.
// - feature.yaml's suite step takes its scope from the input `suite_scope` (default module, `full` asks
//   for the whole suite in that run).
require('../../domains/run').useRunComposition(); // #179: the run's own machine steps come with its composition too
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const REPO_ROOT = path.join(__dirname, '..', '..', '..', '..');
const load = () => require('../../engine/affected-tests');

const emptyConfig = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gitcfg-175-')), 'config');
fs.writeFileSync(emptyConfig, '');
process.env.GIT_CONFIG_GLOBAL = emptyConfig;
process.env.GIT_CONFIG_NOSYSTEM = '1';

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'init.defaultBranch=main', '-c', 'core.autocrlf=false', ...args], { cwd, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();

const tmp = (t, prefix) => {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  return dir;
};

const E = 'packages/engine';
const MAP = {
  modules: {
    shared: { layer: 0, paths: ['../shared/'] },
    workspace: { layer: 2, paths: ['engine/workspace/'] },
    backlog: { layer: 7, paths: ['domains/backlog/'] },
    roadmap: { layer: 8, paths: ['domains/roadmap/'] },
    po: { layer: 9, paths: ['domains/po/'] },
    night: { layer: 9, paths: ['domains/night/'] },
  },
};

// shared ← workspace ← backlog ← po ← night; roadmap alone; engine/orphan.js in no module.
const FILES = {
  'package.json': '{"name":"fx","private":true,"workspaces":["packages/*","apps/*"]}\n',
  'test/guards.json': JSON.stringify(['test/repo-guard.test.js']),
  'test/repo-guard.test.js': "require('node:test');\n",
  'packages/shared/package.json': '{"name":"@fx/shared"}\n',
  'packages/shared/util.js': 'module.exports = 1;\n',
  'packages/shared/test/util.test.js': "require('../util');\n",
  [`${E}/package.json`]: '{"name":"@fx/engine"}\n',
  [`${E}/modules.json`]: `${JSON.stringify(MAP, null, 2)}\n`,
  [`${E}/engine/workspace/paths.js`]: "require('../../../shared/util');\nmodule.exports = 1;\n",
  [`${E}/engine/orphan.js`]: 'module.exports = 1;\n',
  [`${E}/domains/backlog/store.js`]: "require('../../engine/workspace/paths');\nmodule.exports = 1;\n",
  [`${E}/domains/po/plan.js`]: "require('../backlog/store');\nmodule.exports = 1;\n",
  [`${E}/domains/night/watch.js`]: "require('../po/plan');\nmodule.exports = 1;\n",
  [`${E}/domains/roadmap/map.js`]: 'module.exports = 1;\n',
  [`${E}/test/workspace/paths.test.js`]: "require('../../engine/workspace/paths');\n",
  [`${E}/test/backlog/store.test.js`]: "require('../../domains/backlog/store');\n",
  [`${E}/test/backlog/unrelated.test.js`]: "require('node:test');\n",
  [`${E}/test/po/plan.test.js`]: "require('../../domains/po/plan');\n",
  [`${E}/test/night/watch.test.js`]: "require('../../domains/night/watch');\n",
  [`${E}/test/roadmap/map.test.js`]: "require('../../domains/roadmap/map');\n",
  [`${E}/test/roadmap/orphan.test.js`]: "require('../../engine/orphan');\n",
  [`${E}/test/roadmap/reads-store.test.js`]: "const fs = require('fs');\nconst path = require('path');\nfs.readFileSync(path.join(__dirname, '..', '..', 'domains', 'backlog', 'store.js'), 'utf8');\n",
  'apps/desktop/package.json': '{"name":"@fx/desktop"}\n',
  'apps/desktop/src/view.js': 'module.exports = 1;\n',
  'apps/desktop/test/view.test.js': "require('../src/view');\n",
};

const T = {
  workspace: `${E}/test/workspace/paths.test.js`,
  store: `${E}/test/backlog/store.test.js`,
  unrelated: `${E}/test/backlog/unrelated.test.js`,
  po: `${E}/test/po/plan.test.js`,
  night: `${E}/test/night/watch.test.js`,
  roadmap: `${E}/test/roadmap/map.test.js`,
  orphan: `${E}/test/roadmap/orphan.test.js`,
  reads: `${E}/test/roadmap/reads-store.test.js`,
  shared: 'packages/shared/test/util.test.js',
  desktop: 'apps/desktop/test/view.test.js',
};

// the fixture on main, then a branch `work` with the given changes committed; without: files left out
function repo(t, { without = [] } = {}) {
  const dir = tmp(t, 'affected-175-');
  const write = (f, text) => { fs.mkdirSync(path.join(dir, path.dirname(f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); };
  for (const [f, text] of Object.entries(FILES)) if (!without.includes(f)) write(f, text);
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'base');
  git(dir, 'checkout', '-q', '-b', 'work');
  return {
    dir,
    change: (...files) => {
      for (const f of files) write(f, `${fs.readFileSync(path.join(dir, f), 'utf8')}// changed\n`);
      git(dir, 'add', '-A');
      git(dir, 'commit', '-q', '-m', 'change');
    },
  };
}

const select = (dir) => load().affectedTests({ root: dir, base: 'main', scope: 'module', remote: false });
const has = (sel, f) => sel.files.includes(f);
const shown = (sel) => JSON.stringify({ mode: sel.mode, why: sel.why, reasons: sel.reasons });

// ---- the selection --------------------------------------------------------------------------------

test('#175 one module changed: its own tests and its direct consumers\' tests, each with its reason; not the consumers of its consumers', (t) => {
  const r = repo(t);
  r.change(`${E}/domains/backlog/store.js`);
  const sel = select(r.dir);
  assert.equal(sel.mode, 'module', shown(sel));
  for (const f of [T.store, T.unrelated, T.po]) assert.equal(has(sel, f), true, `selects ${f}: ${shown(sel)}`);
  assert.match(String(sel.reasons[T.unrelated]), /module backlog/, `a test the module owns, though it imports nothing: ${shown(sel)}`);
  assert.match(String(sel.reasons[T.po]), /consumer of backlog: po/, shown(sel));
  for (const f of [T.night, T.roadmap, T.workspace, T.shared, T.desktop]) assert.equal(has(sel, f), false, `leaves out ${f}: ${shown(sel)}`);
});

test('#175 a test that reads a changed path from disk stays selected (#695)', (t) => {
  const r = repo(t);
  r.change(`${E}/domains/backlog/store.js`);
  const sel = select(r.dir);
  assert.equal(sel.mode, 'module', shown(sel));
  assert.equal(has(sel, T.reads), true, shown(sel));
});

test('#175 a changed test file is selected itself, with the reason "changed"', (t) => {
  const r = repo(t);
  r.change(T.roadmap);
  const sel = select(r.dir);
  assert.equal(sel.mode, 'module', shown(sel));
  assert.equal(has(sel, T.roadmap), true, shown(sel));
  assert.match(String(sel.reasons[T.roadmap]), /changed/, shown(sel));
  for (const f of [T.store, T.po, T.night]) assert.equal(has(sel, f), false, `leaves out ${f}: ${shown(sel)}`);
});

test('#175 a base module changed (workspace): its tests and its direct consumers\' tests, by the same rule', (t) => {
  const r = repo(t);
  r.change(`${E}/engine/workspace/paths.js`);
  const sel = select(r.dir);
  assert.equal(sel.mode, 'module', shown(sel));
  for (const f of [T.workspace, T.store, T.unrelated]) assert.equal(has(sel, f), true, `selects ${f}: ${shown(sel)}`);
  assert.match(String(sel.reasons[T.workspace]), /module workspace/, shown(sel));
  assert.match(String(sel.reasons[T.unrelated]), /consumer of workspace: backlog/, shown(sel));
  for (const f of [T.po, T.night]) assert.equal(has(sel, f), false, `leaves out ${f}: ${shown(sel)}`);
});

test('#175 shared changed: the engine tests of its direct consumers, and its own workspace\'s tests by the import graph', (t) => {
  const r = repo(t);
  r.change('packages/shared/util.js');
  const sel = select(r.dir);
  assert.equal(sel.mode, 'module', shown(sel));
  assert.equal(has(sel, T.workspace), true, shown(sel));
  assert.match(String(sel.reasons[T.workspace]), /consumer of shared: workspace/, shown(sel));
  assert.equal(has(sel, T.shared), true, `packages/shared's own test, by the import graph: ${shown(sel)}`);
  for (const f of [T.store, T.po, T.night, T.desktop]) assert.equal(has(sel, f), false, `leaves out ${f}: ${shown(sel)}`);
});

test('#175 tests outside packages/engine keep the import-graph selection', (t) => {
  const r = repo(t);
  r.change(`${E}/domains/backlog/store.js`, 'apps/desktop/src/view.js');
  const sel = select(r.dir);
  assert.equal(sel.mode, 'module', shown(sel));
  assert.equal(has(sel, T.desktop), true, shown(sel));
  assert.match(String(sel.reasons[T.desktop]), /imports apps\/desktop\/src\/view\.js/, shown(sel));
});

test('#175 the module map changed: a shared root, the whole suite', (t) => {
  const r = repo(t);
  r.change(`${E}/modules.json`);
  const sel = select(r.dir);
  assert.equal(sel.mode, 'all', shown(sel));
  assert.deepEqual(sel.files, []);
  assert.match(sel.why, /a shared root changed \(.*modules\.json.*\)/, shown(sel));
});

test('#175 a shared root (package.json, scripts/test.js) changed under scope module: the whole suite', (t) => {
  const r = repo(t);
  r.change('package.json');
  const sel = select(r.dir);
  assert.equal(sel.mode, 'all', shown(sel));
  assert.match(sel.why, /a shared root changed/, shown(sel));
});

test('#175 never fewer than asked: a project without modules.json keeps today\'s selection', (t) => {
  const r = repo(t, { without: [`${E}/modules.json`] });
  r.change(`${E}/domains/backlog/store.js`);
  const sel = select(r.dir);
  assert.equal(sel.mode, 'affected', shown(sel));
  assert.equal(has(sel, T.night), true, `the import graph reaches night through po: ${shown(sel)}`);
});

test('#175 never fewer than asked: a changed source file in no module keeps today\'s selection for the whole change', (t) => {
  const r = repo(t);
  r.change(`${E}/engine/orphan.js`, `${E}/domains/backlog/store.js`);
  const sel = select(r.dir);
  assert.equal(sel.mode, 'affected', shown(sel));
  assert.equal(has(sel, T.orphan), true, shown(sel));
  assert.equal(has(sel, T.night), true, `today's transitive selection: ${shown(sel)}`);
});

// ---- the CLI --------------------------------------------------------------------------------------

test('#175 scripts/affected-tests.js --scope module prints the module selection', (t) => {
  const r = repo(t);
  r.change(`${E}/domains/backlog/store.js`);
  const out = execFileSync(process.execPath, [path.join(REPO_ROOT, 'scripts', 'affected-tests.js'), '--root', r.dir, '--base', 'main', '--scope', 'module', '--json'], { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const sel = JSON.parse(out);
  assert.equal(sel.mode, 'module', out.slice(0, 2000));
  assert.equal(sel.files.includes(T.po), true, out.slice(0, 2000));
  assert.equal(sel.files.includes(T.night), false, out.slice(0, 2000));
});

// ---- the suite step: scope module, the final round included ----------------------------------------

function machineFolder(t) {
  const root = tmp(t, 'suite-175-machine-');
  const saved = {};
  for (const k of ['TEMP', 'TMP', 'TMPDIR', 'CRAFTORIO_LOCKS_DIR']) saved[k] = process.env[k];
  process.env.TEMP = root;
  process.env.TMP = root;
  process.env.TMPDIR = root;
  process.env.CRAFTORIO_LOCKS_DIR = path.join(root, 'craftorio', 'locks');
  t.after(() => { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });
}

const TEST_PATH = /[\w./-]+\.test\.js/g;

// the stubbed suite command (as #736's): every call recorded with its command and the files it ran (null: whole)
function fakeSuite() {
  const calls = [];
  const run = async ({ command, env, logFile }) => {
    const listFile = env?.CRAFTORIO_TEST_FILES;
    const listed = listFile ? fs.readFileSync(path.resolve(listFile), 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean) : [];
    const named = String(command).match(TEST_PATH) || [];
    const files = listed.length || named.length ? [...new Set([...listed, ...named])].sort() : null;
    calls.push({ command: String(command), files });
    const total = files ? files.length : 1000;
    if (logFile) fs.appendFileSync(logFile, `ℹ tests ${total}\nℹ pass ${total}\nℹ fail 0\n`);
    return { code: 0, timedOut: false, error: null };
  };
  return { run, calls };
}

function engineRun(t, worktree, step) {
  const suiteStep = require('../../engine/suite-step');
  const machineActions = require('../../engine/machine-actions');
  const { WorkflowRun } = require('../../engine/workflow');
  const runDir = path.join(tmp(t, 'suite-175-run-'), 'runs', 'run-175');
  fs.mkdirSync(runDir, { recursive: true });
  const suite = fakeSuite();
  const state = Object.create(WorkflowRun.prototype);
  Object.assign(state, {
    mock: false,
    mockSequences: {},
    machine: {
      ...machineActions.real(),
      simulated: false,
      runSuite: (opts) => suiteStep.runSuite({ ...opts, run: suite.run }),
      noteFailingOnMain: () => {},
      confirmedOnMain: () => [],
    },
    runDir,
    runId: 'run-175',
    worktree: { repo: worktree, base: 'main' },
    ctx: { worktree_dir: worktree, steps: {} },
    abort: new AbortController(),
    preexisting: [],
    suiteRuns: { engine: 0 },
    suiteFailedFiles: [],
    fullSuitePassed: false,
    watchMemory: () => ({ stop() {} }),
    emitEvent: () => {},
  });
  const outputs = [];
  const round = async () => {
    const visits = outputs.length + 1;
    const out = await state.suiteRound(step, { visits, outputs: [...outputs] }, { execution: visits, reruns: 0, stopped: [] });
    outputs.push(out);
    return out;
  };
  return { suite, round };
}

const MODULE_STEP = { id: 'suite', type: 'suite', command: 'npm test', scope: 'module', whole_command: 'npm run test:affected', base_check: false };
const calls = (suite) => JSON.stringify(suite.calls.map((c) => ({ command: c.command, files: c.files || 'whole' })));

test('#175 a scope: module round runs the module selection and the guards, and its final round is the same selection, never the whole suite', async (t) => {
  machineFolder(t);
  const r = repo(t);
  r.change(`${E}/domains/backlog/store.js`);
  const { suite, round } = engineRun(t, r.dir, MODULE_STEP);
  const out = await round();
  assert.equal(out.status, 'pass', `${out.message} ${calls(suite)}`);
  assert.equal(suite.calls.length > 0, true, 'the round ran the suite');
  assert.equal(suite.calls.some((c) => c.files === null), false, `no whole-suite call: ${calls(suite)}`);
  assert.equal(suite.calls.some((c) => /test:affected/.test(c.command)), false, `no whole_command (npm run test:affected): ${calls(suite)}`);
  const ran = suite.calls.flatMap((c) => c.files || []);
  for (const f of [T.store, T.unrelated, T.po, 'test/repo-guard.test.js']) assert.equal(ran.includes(f), true, `runs ${f}: ${calls(suite)}`);
  assert.equal(ran.includes(T.night), false, `leaves out ${T.night}: ${calls(suite)}`);
});

test('#175 a scope: module round in a project without modules.json falls back to today\'s affected round', async (t) => {
  machineFolder(t);
  const r = repo(t, { without: [`${E}/modules.json`] });
  r.change(`${E}/domains/backlog/store.js`);
  const { suite, round } = engineRun(t, r.dir, MODULE_STEP);
  const out = await round();
  assert.equal(out.status, 'pass', `${out.message} ${calls(suite)}`);
  const ran = suite.calls.flatMap((c) => c.files || []);
  assert.equal(ran.includes(T.night), true, `today's import-graph selection reaches night: ${calls(suite)}`);
});

// ---- the workflows ----------------------------------------------------------------------------------

test('#175 feature.yaml\'s suite step can select by module, and runs the whole suite by default (#571)', () => {
  const { loadWorkflow } = require('../../engine/workflow');
  const wf = loadWorkflow(path.join(REPO_ROOT, 'workflows', 'feature.yaml'));
  const suite = wf.steps.find((s) => s.id === 'suite');
  assert.equal(suite.scope, "{{ 'changed' if inputs.tests_where == 'ci' else inputs.suite_scope }}"); // #614: its own scope when the tests are left to the pull request
  const input = wf.inputs?.suite_scope;
  assert.equal(Boolean(input), true, 'the workflow has a suite_scope input');
  assert.equal(input.default, 'full');
  assert.equal(Array.isArray(input.enum) && input.enum.includes('module') && input.enum.includes('full'), true, `suite_scope offers module and full: ${JSON.stringify(input.enum)}`);
});

test('#175 the release workflow still runs the whole unit suite', () => {
  const { loadWorkflow } = require('../../engine/workflow');
  const wf = loadWorkflow(path.join(REPO_ROOT, 'workflows', 'release.yaml'));
  const unit = wf.steps.find((s) => s.id === 'unit');
  assert.equal(unit.type, 'suite');
  assert.equal(unit.scope === undefined || unit.scope === 'full', true, `release unit scope: ${unit.scope}`);
});
