// #177: characterization tests pinned before the engine's base, middle and feature modules lose their upward requires
// (workspace → providers, platform → workspace/providers, agents → project, project → backlog/checks, run → night,
// oracle → night, roadmap → po). They go through the engine server over HTTP (the craftorio-engine bin on a scratch
// workspace, simulation only: test/service/contract/harness.js), a seam above every file the refactor moves, and
// describe what a client sees today:
// - workspace:get / app:info: the workspace folders and the simulation switch (workspace, platform);
// - env:details: a simulated CLI (simulated-clis, providers);
// - nightwatch:state: the night's limits, the simulation flag and the watch (night, oracle);
// - analytics:occupancy: no runs yet (insights, occupancy);
// - agents:list / skills:list: the built-in and workflow agents, the bundled skills (agents);
// - projects:create / projects:inputHints: a project's run defaults (project → checks);
// - releases:list / roadmap:get: a fresh project's releases and roadmap (releases, roadmap, backlog).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startEngine, callChannel } = require('./contract/harness');

const LIMIT = { timeout: 120000 };
let engine = null;
const folders = [];

async function call(channel, arg) {
  const res = await callChannel(engine.url, engine.token, channel, arg);
  assert.equal(res.status, 200, `${channel} answered ${res.status}: ${JSON.stringify(res.body).slice(0, 300)}`);
  return res.body.result;
}

function folder(prefix, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
  folders.push(dir);
  return dir;
}

// creates the project once per id (the tests may run in any order)
const created = new Map();
function project(id, name, files) {
  if (!created.has(id)) created.set(id, call('projects:create', { name, folder: folder(`pin-177-${id}-`, files) }));
  return created.get(id);
}
const nodeProject = () => project('node', 'Node', { 'package.json': JSON.stringify({ name: 'x', scripts: { test: 'node --test', lint: 'eslint .' } }) });
const emptyProject = () => project('empty', 'Empty', {});

test.before(async () => {
  const had = Object.hasOwn(process.env, 'CRAFTORIO_E2E_CLI_READY');
  const previous = process.env.CRAFTORIO_E2E_CLI_READY;
  process.env.CRAFTORIO_E2E_CLI_READY = 'claude'; // the started engine inherits it
  try {
    engine = await startEngine();
  } finally {
    if (had) process.env.CRAFTORIO_E2E_CLI_READY = previous;
    else delete process.env.CRAFTORIO_E2E_CLI_READY;
  }
  // the texts the service writes (release notes) follow the computer's language when none is chosen (#424): the
  // English pinned here, so the expectations hold on a pt-BR machine too
  await call('settings:set', { language: { agents: 'interface', issues: 'interface', interface: 'en' } });
}, LIMIT);

test.after(async () => {
  if (engine) await engine.stop();
  for (const dir of folders) fs.rmSync(dir, { recursive: true, force: true });
});

test('#177 workspace:get names the workspace folders under its root and the registry outside it', LIMIT, async () => {
  const ws = await call('workspace:get');
  const inRoot = Object.fromEntries(Object.entries(ws)
    .filter(([k]) => k !== 'root' && k !== 'registry')
    .map(([k, v]) => [k, path.relative(ws.root, v).split(path.sep).join('/')]));
  assert.deepEqual(inRoot, {
    runs: 'runs', repos: 'repos', projects: 'projects', skills: 'skills', seeds: 'seeds', agents: 'agents',
    workflows: 'workflows', pipelines: 'pipelines', worktrees: 'worktrees', cache: 'cache', localPreviews: 'local-previews',
    backlog: 'backlog', releases: 'releases', reports: 'reports', supervisor: 'supervisor', oracle: 'oracle',
    attachments: 'attachments', discovery: 'discovery', architecture: 'architecture', refactor: 'refactor',
    monitor: 'monitor', pulls: 'pulls', settings: 'settings.json', sessionTitles: 'session-titles.json',
    activeRun: 'active-run.json', index: 'index.db',
  });
  // where the workspace's place is kept: a file in the home folder, the registry's value on Windows
  assert.equal(path.basename(ws.registry), process.platform === 'win32' ? 'WorkspacePath' : '.craftorio.json');
  assert.equal(ws.registry.startsWith(ws.root + path.sep), false);
});

test('#177 app:info reports the simulation-only switch and the workspace\'s workflows folder', LIMIT, async () => {
  const [info, ws] = [await call('app:info'), await call('workspace:get')];
  assert.equal(info.simulationOnly, true);
  assert.equal(info.isPackaged, false);
  assert.equal(info.workflowsDir, ws.workflows);
});

test('#177 env:details answers a CLI the E2E switch marks ready as a simulated, signed-in one', LIMIT, async () => {
  const clis = await call('env:details');
  assert.deepEqual(clis.map((c) => c.id), ['claude', 'codex', 'grok', 'gh', 'glab', 'git', 'gitleaks']);
  assert.deepEqual(clis[0], {
    id: 'claude', name: 'Claude Code', path: '(simulated) claude', version: 'claude (simulated)',
    connected: true, auth: false, account: 'simulated', signInCommand: 'claude /login',
  });
});

test('#177 nightwatch:state of a fresh workspace: simulated, the watch off, the day\'s default limits, none tonight', LIMIT, async () => {
  const state = await call('nightwatch:state');
  assert.equal(state.simulation, true);
  assert.equal(state.oracle, true);
  assert.equal(state.loopCap, 3);
  assert.deepEqual(state.runs, { active: 0, waiting: 0 });
  assert.deepEqual(state.watch, { on: false, until: null, startedAt: null, by: null, active: false, selfHealing: false });
  assert.deepEqual(state.limits, { day: { context: 200000000, cost: 120, duration: 28800000, budget: null }, tonight: null });
  assert.deepEqual(state.permissions.allowed, ['retry', 'refresh']);
  assert.equal(state.permissions.defaults, true);
  assert.deepEqual(state.permissions.catalog.map((p) => p.id), [
    'retry', 'skip', 'regroup', 'fresh-start', 'refresh', 'restore', 'append', 'dispatch', 'commit', 'file-issue', 'promote-release',
  ]);
  assert.deepEqual(state.permissions.never.map((p) => p.id), ['answer-gate', 'close-issue', 'delete-data', 'paid-calls', 'push', 'resume-paused']);
});

test('#177 nightwatch:limits refuses a call without limits (HTTP 400)', LIMIT, async () => {
  const res = await callChannel(engine.url, engine.token, 'nightwatch:limits', null);
  assert.equal(res.status, 400);
  assert.equal(res.body.error, 'Invalid arguments for nightwatch:limits: limits: matches none of 2 alternatives.');
});

test('#177 analytics:occupancy of a workspace with no runs is empty', LIMIT, async () => {
  assert.equal((await call('analytics:occupancy', {})).empty, true);
});

test('#177 agents:list starts with the built-in agents, then the bundled workflows\' own', LIMIT, async () => {
  const ids = (await call('agents:list')).map((a) => a.id);
  assert.deepEqual(ids.slice(0, 5), [
    'supervisor', 'product-owner', 'oracle', 'workflow:analyze-project.yaml:cartographer', 'workflow:analyze-project.yaml:analyst',
  ]);
  for (const id of ['workflow:feature.yaml:developer', 'workflow:feature.yaml:test_writer', 'workflow:fix.yaml:reviewer']) {
    assert.equal(ids.includes(id), true, id);
  }
});

test('#177 skills:list gives the bundled skills, sorted, copied into the workspace', LIMIT, async () => {
  const [skills, ws] = [await call('skills:list'), await call('workspace:get')];
  const names = skills.map((s) => s.name);
  assert.deepEqual(names.slice(0, 3), ['adr-writing', 'arena-synthesis', 'backlog-product-owner']);
  assert.deepEqual([...names].sort((a, b) => a.localeCompare(b)), names);
  for (const n of ['code-review', 'commit-message', 'context-economy']) assert.equal(names.includes(n), true, n);
  const adr = skills[0];
  assert.deepEqual(adr.uses, ['human-writing']);
  assert.equal(adr.path, path.join(ws.skills, 'adr-writing'));
});

test('#177 projects:create records a plain folder as a ready, non-git project', LIMIT, async () => {
  const p = await nodeProject();
  assert.equal(p.id, 'node');
  assert.equal(p.status, 'ready');
  assert.equal(p.repo, null);
  assert.equal(p.isGit, false);
  assert.equal(p.exists, true);
  assert.equal(p.ignoreInstallScripts, true);
  assert.equal((await call('projects:list')).some((x) => x.id === 'node'), true);
});

test('#177 projects:inputHints gives a Node project\'s run defaults: npm test, its lint script as a check', LIMIT, async () => {
  await nodeProject();
  assert.deepEqual(await call('projects:inputHints', 'node'), {
    language: 'js', branches: [], branchList: [], defaultBranch: null, detectedKind: 'backend',
    runDefaults: {
      kind: 'backend', ci: null, variant: null, mode: null, test_order: null, language: 'js', base_branch: null,
      test_command: 'npm test', check_command: '', check_commands: ['npm run lint'], check_rewrites: [],
      e2e_tests: 'off', e2e_command: '', e2e_selection: 'full', ui_folders: [], screenshots: 'off', steps_folders: [],
      unit_command: 'npm test', e2e_suite: 'skip',
    },
  });
});

test('#177 projects:inputHints of an empty folder: no language, kind or command, screenshots of the changed screens', LIMIT, async () => {
  await emptyProject();
  assert.deepEqual(await call('projects:inputHints', 'empty'), {
    language: null, branches: [], branchList: [], defaultBranch: null, detectedKind: null,
    runDefaults: {
      kind: null, ci: null, variant: null, mode: null, test_order: null, language: null, base_branch: null,
      test_command: '', check_command: '', check_commands: [], check_rewrites: [],
      e2e_tests: 'off', e2e_command: '', e2e_selection: 'full', ui_folders: [], screenshots: 'changed', steps_folders: [],
      unit_command: '', e2e_suite: 'skip',
    },
  });
});

test('#177 projects:inputHints without a project has no run defaults', LIMIT, async () => {
  assert.deepEqual(await call('projects:inputHints', null), { language: null, branches: [], defaultBranch: null, detectedKind: null, runDefaults: null });
});

test('#177 releases:list without a project, and for a fresh project: nothing released, 1.0.0 the first stable', LIMIT, async () => {
  assert.deepEqual(await call('releases:list', {}), { projectId: null, releases: [], next: null, line: null, run: null });
  await nodeProject();
  assert.deepEqual(await call('releases:list', { projectId: 'node' }), {
    projectId: 'node', releases: [], upstream: null, importError: null, platformLabel: null,
    next: {
      version: '', since: null, issues: [], runs: [], commits: 0, behind: 0, cost: 0,
      notes: '# Next release\n\nNo issue closed by this release.\n\n0 runs.', generated: true, tagPrefix: null,
    },
    line: null, run: null, candidates: [], stable: { version: '1.0.0', bump: 'first' },
  });
});

test('#177 roadmap:get of a fresh project: planned, no stages', LIMIT, async () => {
  await nodeProject();
  assert.deepEqual(await call('roadmap:get', { projectId: 'node' }), {
    state: 'planned', simulated: false, error: null, pausedBy: null, scope: null, stages: [], updatedAt: null, memoryHold: null,
  });
});
