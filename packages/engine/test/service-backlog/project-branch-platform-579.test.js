// #579 The project's own branch and platform, never `main` and GitHub by habit
// (packages/engine/domains/project/project-inputs.js projectBaseBranch / projectPlatformOf, the one answer):
// - Start Test on the Roadmap (service/areas/roadmap.js startTest) on a project whose repository works on
//   `master` (or `develop`) starts sdlc-test.yaml with that base_branch; with no branch known it is refused, told;
// - a release (releases:start) starts on that branch;
// - the resume's kept-work question (service/areas/resume.js) of a run whose worktree recorded no base names it;
// - the Ways of working's CI (service/areas/workflow-interview.js ciOf) is read for it: a push filter naming
//   `develop` alone, on a project that works on `develop`, runs on its base, not on a PR;
// - a project with no linked repository whose `origin` is on GitLab is on GitLab, and its run takes git_platform gl;
// - what must not change: `main` and GitHub.
//
// Seams: the Roadmap area built from a small ctx as roadmap-start-test-702.test.js (a stub startWorkflowRun at the
// run boundary); the service (test/service/helpers.js makeService) for simulated runs; the project folders are temp
// git repositories (git init on the branch, one commit).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const roadmaps = require('../../domains/roadmap/roadmap');
const projects = require('../../domains/project/projects');
const seeds = require('../../domains/seed/seeds');
const { setupWorkspace } = require('../../domains/workspace/workspace');
const { projectBaseBranch, projectPlatformOf } = require('../../domains/project/project-inputs');
const { ISSUE_WORKFLOW, makeService, roadmapIssue, roadmapProject, until } = require('../service/helpers');

const LIMIT = { timeout: 120000 };
const git = (dir, args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();

// a git repository on `branch` with one commit ({ relative path: text } files too, and `origin` when given)
function repoOn(dir, branch, { origin = null, files = {} } = {}) {
  git(dir, ['init', '-q', `--initial-branch=${branch}`]);
  fs.writeFileSync(path.join(dir, 'README.md'), '# demo\n');
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'init']);
  if (origin) git(dir, ['remote', 'add', 'origin', origin]);
  return dir;
}

const tempDir = (t, name) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `${name}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return dir;
};

// ---- Roadmap: Start Test ------------------------------------------------------------------------------------

const BUILT_PLAN = `---
item: demo
stage: plan
status: accepted
date: 2026-11-01
---
# Plan: demo

## Progress

| Step | Status | Run | Commit / PR |
|---|---|---|---|
| 1. Step 1 (#41) | done | run-0 | abc1234 |
`;

// `branch` null: the folder is no git repository (no branch to detect)
async function roadmapOn(t, branch) {
  const { service, api } = makeService(t);
  const ws = service.workspace();
  fs.writeFileSync(path.join(ws.workflows, 'fixture-issue.yaml'), ISSUE_WORKFLOW);
  const p = await roadmapProject(api, ws, t, [1], `branch-579-${branch || 'none'}`);
  fs.mkdirSync(path.join(p.folder, 'docs', 'work', 'demo'), { recursive: true });
  fs.writeFileSync(path.join(p.folder, 'docs', 'work', 'demo', 'plan.md'), BUILT_PLAN);
  if (branch) repoOn(p.folder, branch);
  roadmaps.saveStages(ws.backlog, p.id, [
    { items: [{ workflow: 'fixture-issue.yaml', number: 1, mock: true, inputs: { item: 'demo' } }] },
  ], { issues: [roadmapIssue(1)] });
  const itemId = roadmaps.readRoadmap(ws.backlog, p.id).stages[0].items[0].id;
  const calls = [];
  const area = require('../../service/areas/roadmap')({
    ws,
    active: new Map(),
    runAlive: () => false,
    startWorkflowRun: async (o) => { calls.push(JSON.parse(JSON.stringify(o))); return { runId: 'run-test-1' }; },
  });
  return { projectId: p.id, itemId, area, calls };
}

for (const branch of ['main', 'master', 'develop']) {
  test(`#579 Start Test on a project that works on ${branch} starts the Test run on ${branch}`, async (t) => {
    const s = await roadmapOn(t, branch);
    await s.area.startTest(s.projectId, s.itemId);
    assert.equal(s.calls[0]?.inputs?.base_branch, branch);
  });
}

test('#579 Start Test on a project with no branch set nor detected is refused and says so, nothing starts', async (t) => {
  const s = await roadmapOn(t, null);
  await assert.rejects(() => s.area.startTest(s.projectId, s.itemId), /cannot tell which branch .* works on/);
  assert.equal(s.calls.length, 0);
});

// ---- the one answer: the saved setting, else the detected branch ----------------------------------------------

test('#579 projectBaseBranch: the saved Base branch wins over the detected one; neither: null', async (t) => {
  const dir = repoOn(tempDir(t, 'base-579'), 'develop');
  assert.deepEqual([
    await projectBaseBranch({ folder: dir }),
    await projectBaseBranch({ folder: dir, runDefaults: { base_branch: 'trunk' } }),
    await projectBaseBranch({ folder: tempDir(t, 'base-579-nogit') }),
  ], ['develop', 'trunk', null]);
});

// ---- Release ------------------------------------------------------------------------------------------------

const RELEASE_FIXTURE = `apiVersion: craftorio/v1
kind: Workflow
metadata:
  name: release
inputs:
  task: { type: string, default: "" }
  version: { type: string, default: "" }
  base_branch: { type: string, default: main }
agents:
  a: { provider: claude, model: m, session: ephemeral }
steps:
  - id: check
    agent: a
    prompt: "check {{ inputs.version }} on {{ inputs.base_branch }}"
`;

for (const branch of ['master', 'develop']) {
  test(`#579 a release on a project that works on ${branch} starts on ${branch}`, LIMIT, async (t) => {
    const folder = repoOn(tempDir(t, `rel-579-${branch}`), branch);
    const { service, api } = makeService(t);
    fs.writeFileSync(path.join(service.workspace().workflows, 'release.yaml'), RELEASE_FIXTURE);
    const p = await api['projects:create']({ name: `Rel579${branch}`, folder });
    const events = [];
    const onEv = (ev) => events.push(ev);
    service.events.on('run:event', onEv);
    t.after(() => service.events.off('run:event', onEv));
    const { runId } = await api['releases:start']({ projectId: p.id, version: '1.0.0', simulated: true });
    await until(() => events.some((e) => e.run_id === runId && e.type === 'workflow.finished'));
    assert.equal(events.find((e) => e.run_id === runId && e.type === 'workflow.started')?.inputs?.base_branch, branch);
  });
}

// ---- Resume: the kept-work question -------------------------------------------------------------------------

const KEPT_WORKFLOW = `apiVersion: craftorio/v1
kind: Workflow
metadata:
  name: fixture-kept
inputs:
  task: { type: string, required: true }
  repo_path: { type: string, required: true }
  issues: { type: array, default: [] }
agents:
  a: { provider: claude, model: m, session: ephemeral }
steps:
  - id: plan
    agent: a
    prompt: "plan"
  - id: develop
    agent: a
    prompt: "develop"
`;

// a repository on `branch` with the run's worktree on its branch `feature` one commit ahead, and an ended run whose
// worktree.ready recorded no base (as a workflow without one does)
function keptRun(t, ws, branch, n) {
  const repo = repoOn(tempDir(t, `kept-579-${branch}`), branch);
  const wt = path.join(tempDir(t, `kept-579-wt-${branch}`), 'wt');
  git(repo, ['worktree', 'add', '-q', '-b', 'feature', wt]);
  fs.writeFileSync(path.join(wt, 'widget.js'), 'own\n');
  git(wt, ['add', '-A']);
  git(wt, ['commit', '-q', '-m', 'own']);
  const runId = `20261210-100000-kept579${n}`;
  const dir = path.join(ws.runs, runId);
  fs.mkdirSync(dir, { recursive: true });
  const issues = [{ number: n, url: `https://github.com/o/r/issues/${n}`, title: `Issue ${n}` }];
  const at = (s) => new Date(Date.parse('2026-12-10T10:00:00.000Z') + s * 1000).toISOString();
  const ev = [
    { ts: at(0), type: 'workflow.started', run_id: runId, workflow: 'fixture-kept', file: 'fixture-kept.yaml', inputs: { task: 't' }, mock: false, issues },
    { ts: at(1), type: 'worktree.ready', dir: wt, repo, branch: 'feature' },
    { ts: at(2), type: 'step.started', step_id: 'plan', agent: 'a' },
    { ts: at(60), type: 'step.finished', step_id: 'plan' },
    { ts: at(61), type: 'step.started', step_id: 'develop', agent: 'a' },
  ];
  fs.writeFileSync(path.join(dir, 'events.jsonl'), `${ev.map((e) => JSON.stringify(e)).join('\n')}\n`);
  fs.writeFileSync(path.join(dir, 'summary.json'), JSON.stringify({
    run_id: runId, workflow: 'fixture-kept', status: 'interrupted', started_at: at(0), finished_at: at(90), duration_ms: 90000, issues, inputs: { task: 't' }, sessions: [],
  }));
  return issues;
}

for (const [branch, n] of [['master', 1], ['develop', 2]]) {
  test(`#579 the kept-work question of a run on a project that works on ${branch} names ${branch}, not main`, async (t) => {
    const { service, api } = makeService(t);
    const ws = service.workspace();
    fs.writeFileSync(path.join(ws.workflows, 'fixture-kept.yaml'), KEPT_WORKFLOW);
    const issues = keptRun(t, ws, branch, n);
    const out = await api['run:start']({ file: 'fixture-kept.yaml', inputs: { task: 't', repo_path: '.' }, mock: true, issues });
    assert.ok(out.kept, `a kept-work question: ${JSON.stringify(out).slice(0, 300)}`);
    const text = JSON.stringify(out.kept.choices);
    assert.deepEqual([text.includes(branch), /\bmain\b/.test(text)], [true, false], text);
  });
}

// ---- CI: the Ways of working's reading ----------------------------------------------------------------------

const ciYaml = (branch) => `on:\n  push:\n    branches: [${branch}]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm test\n`;

async function interviewCi(t, branch) {
  const ws = setupWorkspace(tempDir(t, 'wfi-579-ws'), { persist: false });
  seeds.seedSeeds(seeds.BUNDLED_SEEDS_DIR, ws.seeds);
  const folder = repoOn(tempDir(t, `wfi-579-${branch}`), branch, { files: { 'package.json': '{ "scripts": { "test": "node --test" } }\n', '.github/workflows/ci.yml': ciYaml(branch) } });
  const project = await projects.createProject(ws.projects, { name: 'demo', folder });
  const ctx = { ws, host: { appVersion: '9.9.9', isPackaged: false }, oracleService: () => { throw new Error('no model under simulation'); }, events: { emit: () => {} }, notify: () => {} };
  const out = await require('../../service/areas/workflow-interview')(ctx).workflowInterview({ projectId: project.id });
  return out.profile.ci;
}

for (const branch of ['main', 'master', 'develop', 'trunk']) {
  test(`#579 the CI of a project that works on ${branch}: a push filter naming ${branch} alone runs on its base (release)`, LIMIT, async (t) => {
    assert.equal(await interviewCi(t, branch), 'release');
  });
}

// ---- Platform: the host of origin ---------------------------------------------------------------------------

test('#579 a project with no linked repository whose origin is on GitLab is on GitLab; on GitHub stays GitHub', async (t) => {
  const gitlab = repoOn(tempDir(t, 'platform-579-gitlab'), 'main', { origin: 'https://gitlab.com/acme/demo.git' });
  const github = repoOn(tempDir(t, 'platform-579-github'), 'main', { origin: 'git@github.com:acme/demo.git' });
  const none = repoOn(tempDir(t, 'platform-579-none'), 'main');
  assert.deepEqual([
    (await projectPlatformOf({ id: 'a', folder: gitlab }))?.id,
    (await projectPlatformOf({ id: 'b', folder: github }))?.id,
    (await projectPlatformOf({ id: 'c', folder: none }))?.id ?? null,
  ], ['gitlab', 'github', null]);
});

const PLATFORM_WORKFLOW = `apiVersion: craftorio/v1
kind: Workflow
metadata:
  name: fixture-platform
inputs:
  task: { type: string, default: "t" }
  repo_path: { type: string, default: "" }
  git_platform: { type: string, enum: [gh, gl], default: gh }
agents:
  a: { provider: claude, model: m, session: ephemeral }
steps:
  - id: one
    agent: a
    prompt: "on {{ inputs.git_platform }}"
`;

for (const [host, short] of [['gitlab.com', 'gl'], ['github.com', 'gh']]) {
  test(`#579 a run on a project with no linked repository whose origin is on ${host} takes git_platform ${short}`, LIMIT, async (t) => {
    const folder = repoOn(tempDir(t, `run-579-${short}`), 'main');
    const { service, api } = makeService(t);
    fs.writeFileSync(path.join(service.workspace().workflows, 'fixture-platform.yaml'), PLATFORM_WORKFLOW);
    const p = await api['projects:create']({ name: `Plat579${short}`, folder });
    git(folder, ['remote', 'add', 'origin', `https://${host}/acme/demo.git`]); // added after the import: no linked repository
    assert.equal(projects.readProject(service.workspace().projects, p.id).repo || null, null);
    const events = [];
    const onEv = (ev) => events.push(ev);
    service.events.on('run:event', onEv);
    t.after(() => service.events.off('run:event', onEv));
    const { runId } = await api['run:start']({ file: 'fixture-platform.yaml', inputs: { repo_path: folder }, mock: true, projectId: p.id });
    await until(() => events.some((e) => e.run_id === runId && e.type === 'workflow.finished'));
    assert.equal(events.find((e) => e.run_id === runId && e.type === 'workflow.started')?.inputs?.git_platform, short);
  });
}
