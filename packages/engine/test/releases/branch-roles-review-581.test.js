// #581 (review 2) the branch roles where a name or a single merge could mislead: a topic with a merge from a branch
// gone is no fixed branch, a production branch that gives one back-merge stays production, the questions' defaults
// never name one branch twice, and the person's answer reaches the run's base branch (and survives a new analysis);
// a topic in checkout with no origin/HEAD is no fixed branch.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const yaml = require('js-yaml');
const { branchRoles } = require('../../domains/releases/branch-roles');
const { openQuestions, composeWorkflowSet } = require('../../domains/workflow/workflow-compose');
const { projectRunDefaults, runDefaultsWith, savedProfile } =require('../../domains/project/project-run-defaults');
const { setupWorkspace } = require('../../domains/workspace/workspace');
const projects = require('../../domains/project/projects');
const seeds = require('../../domains/seed/seeds');
const workflowInterviewArea = require('../../service/areas/workflow-interview');
const { makeCase, makeRepo } = require('../fixtures/team-repos');

const ANA = ['Ana Souza', 'ana@example.com'];
const BRUNO = ['Bruno Lima', 'bruno@example.net'];

function tmp(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return dir;
}

const git = async (folder, argv) => {
  try { return execFileSync('git', argv, { cwd: folder, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return null; }
};
const deleteBranch = (dir, name) => execFileSync('git', ['branch', '-q', '-D', name], { cwd: dir, stdio: 'ignore' });

// squash merges on main, and feature-x holding a merge from a branch since deleted (a pull, a stacked pull request)
function squashWithStrayMerge(t) {
  const dir = tmp(t, 'roles-581-stray-');
  const g = makeRepo(dir, { cfgDir: tmp(t, 'roles-581-cfg-') });
  g.commit(ANA, 'Initial commit', { rel: 'README.md', text: '# lib\n' });
  g.squash(1, ANA, 'feat: one');
  g.squash(2, BRUNO, 'feat: two');
  g.branch('feature-x');
  g.commit(BRUNO, 'wip: x');
  g.branch('gone');
  g.commit(ANA, 'wip: stacked');
  g.checkout('feature-x');
  g.commit(BRUNO, 'wip: x again', { rel: 'src/x.js' });
  g.merge('gone', BRUNO, 'Merge branch gone into feature-x');
  deleteBranch(dir, 'gone');
  g.checkout('main');
  g.squash(3, ANA, 'feat: three', 'src/three.js');
  return { dir, g };
}

test('#581 a topic with a merge from a branch gone is no base: squash merges stay on main', async (t) => {
  const { dir } = squashWithStrayMerge(t);
  const roles = await branchRoles(dir, git, { defaultBranch: 'main' });
  assert.equal(roles.base, 'main');
  assert.equal(roles.release, 'main');
});

test('#581 the CI deploying from main does not make a stray topic the work base', async (t) => {
  const { dir } = squashWithStrayMerge(t);
  const roles = await branchRoles(dir, git, { defaultBranch: 'main', deploysFrom: ['main'] });
  assert.equal(roles.base, 'main');
  assert.equal(roles.release, 'main');
});

test('#581 a topic merged into main and left there is never the production branch', async (t) => {
  const { dir, g } = squashWithStrayMerge(t);
  g.merge('feature-x', ANA, 'Merge branch feature-x');
  g.squash(4, BRUNO, 'feat: four', 'src/four.js');
  const roles = await branchRoles(dir, git, { defaultBranch: 'main' });
  assert.equal(roles.release, 'main');
  assert.equal(roles.base, 'main');
});

test('#581 develop as the default branch, main taking its releases and giving one back-merge: main is production', async (t) => {
  const dir = tmp(t, 'roles-581-backmerge-');
  const g = makeRepo(dir, { cfgDir: tmp(t, 'roles-581-cfg-') });
  g.commit(ANA, 'Initial commit', { rel: 'README.md', text: '# app\n' });
  g.branch('develop');
  g.pr(1, 'develop', ANA, [[BRUNO, 'feat: one', 'src/one.js']]);
  g.pr(2, 'develop', BRUNO, [[ANA, 'feat: two', 'src/two.js']]);
  g.checkout('main');
  g.merge('develop', ANA, 'Release 1.0');
  g.pr(3, 'develop', ANA, [[BRUNO, 'feat: three', 'src/three.js']]);
  g.checkout('main');
  g.merge('develop', ANA, 'Release 1.1');
  g.checkout('develop');
  g.merge('main', ANA, 'Merge main back into develop');
  const roles = await branchRoles(dir, git, { defaultBranch: 'develop' });
  assert.equal(roles.base, 'develop');
  assert.equal(roles.release, 'main');
});

test('#581 the branch questions default to a work-branch name and to main, never the same branch twice', () => {
  const ask = (fixed) => Object.fromEntries(openQuestions({ mode: 'remote' }, { branches: { fixed } }).map((q) => [q.id, q.default]));
  assert.deepEqual([ask(['main', 'staging']).baseBranch, ask(['main', 'staging']).releaseBranch], ['staging', 'main']);
  assert.deepEqual([ask(['dev', 'main', 'staging']).baseBranch, ask(['dev', 'main', 'staging']).releaseBranch], ['dev', 'main']);
  const other = ask(['trunk', 'live']);
  assert.notEqual(other.baseBranch, other.releaseBranch);
});

test('#581 the answered branches become the composed workflows\' base branches', () => {
  const { workflows } = composeWorkflowSet({ profile: { mode: 'remote', release: 'milestone', ci: 'none', tests: 'unit' }, answers: { baseBranch: 'dev', releaseBranch: 'main' }, facts: { languages: [], skills: [] } });
  const base = (name) => yaml.load(workflows.find((w) => w.name === name).yaml).inputs.base_branch.default;
  assert.equal(base('feature'), 'dev');
  assert.equal(base('fix'), 'dev');
  assert.equal(base('release'), 'main');
});

test('#581 with dev, staging and main, the person\'s answer is the run\'s base branch', async (t) => {
  const before = process.env.CRAFTORIO_SIMULATION_ONLY;
  process.env.CRAFTORIO_SIMULATION_ONLY = '1';
  t.after(() => { if (before === undefined) delete process.env.CRAFTORIO_SIMULATION_ONLY; else process.env.CRAFTORIO_SIMULATION_ONLY = before; });
  const dir = tmp(t, 'roles-581-three-');
  makeCase('three-fixed-branches', dir, { cfgDir: tmp(t, 'roles-581-cfg-') });
  const ws = setupWorkspace(tmp(t, 'roles-581-ws-'), { persist: false });
  seeds.seedSeeds(seeds.BUNDLED_SEEDS_DIR, ws.seeds);
  const project = await projects.createProject(ws.projects, { name: 'three', folder: dir });
  const ctx = { ws, host: { appVersion: '9.9.9', isPackaged: false }, oracleService: () => { throw new Error('no model under simulation'); }, events: { emit: () => {} }, notify: () => {} };
  const area = workflowInterviewArea(ctx);
  const first = await area.workflowInterview({ projectId: project.id });
  assert.equal(first.profile.baseBranch, null);
  assert.ok(first.questions.some((q) => q.id === 'baseBranch'));
  await area.workflowCompose({ projectId: project.id, answers: { baseBranch: 'dev', releaseBranch: 'main' }, write: true });
  const profile = savedProfile(path.join(ws.root, 'architecture'), project.id);
  assert.equal(profile.baseBranch, 'dev');
  assert.equal(runDefaultsWith({ project, profile, defaultBranch: 'main' }).base_branch, 'dev');
  // an existing project's saved base branch stays
  assert.equal(runDefaultsWith({ project: { ...project, runDefaults: { base_branch: 'staging' } }, profile, defaultBranch: 'main' }).base_branch, 'staging');
  const last = await area.workflowInterviewLast({ projectId: project.id });
  assert.equal(last.profile.baseBranch, 'dev');
  assert.equal(last.questions.some((q) => q.id === 'baseBranch'), false);
});

function simulationArea(t, prefix, dir) {
  const before = process.env.CRAFTORIO_SIMULATION_ONLY;
  process.env.CRAFTORIO_SIMULATION_ONLY = '1';
  t.after(() => { if (before === undefined) delete process.env.CRAFTORIO_SIMULATION_ONLY; else process.env.CRAFTORIO_SIMULATION_ONLY = before; });
  const ws = setupWorkspace(tmp(t, `${prefix}ws-`), { persist: false });
  seeds.seedSeeds(seeds.BUNDLED_SEEDS_DIR, ws.seeds);
  const ctx = { ws, host: { appVersion: '9.9.9', isPackaged: false }, oracleService: () => { throw new Error('no model under simulation'); }, events: { emit: () => {} }, notify: () => {} };
  return { ws, area: workflowInterviewArea(ctx), project: () => projects.createProject(ws.projects, { name: 'p', folder: dir }) };
}

test('#581 the answered base branch survives a new analysis: runs still start from dev', async (t) => {
  const dir = tmp(t, 'roles-581-again-');
  makeCase('three-fixed-branches', dir, { cfgDir: tmp(t, 'roles-581-cfg-') });
  const { ws, area, project: create } = simulationArea(t, 'roles-581-again-', dir);
  const project = await create();
  await area.workflowInterview({ projectId: project.id });
  await area.workflowCompose({ projectId: project.id, answers: { baseBranch: 'dev', releaseBranch: 'main' }, write: true });
  await area.workflowInterview({ projectId: project.id });
  const profile = savedProfile(path.join(ws.root, 'architecture'), project.id);
  assert.equal(profile?.baseBranch, 'dev');
  assert.equal((await projectRunDefaults({ project, profile })).base_branch, 'dev');
});

test('#581 with no origin/HEAD, a topic branch in checkout is no fixed branch beside integration and prod', async (t) => {
  const dir = tmp(t, 'roles-581-topic-');
  makeCase('git-flow-other-names', dir, { cfgDir: tmp(t, 'roles-581-cfg-') });
  const run = (argv) => execFileSync('git', ['-c', 'commit.gpgsign=false', ...argv], { cwd: dir, stdio: 'ignore', env: { ...process.env, GIT_AUTHOR_NAME: 'Bruno Lima', GIT_AUTHOR_EMAIL: 'bruno@example.net', GIT_COMMITTER_NAME: 'Bruno Lima', GIT_COMMITTER_EMAIL: 'bruno@example.net', GIT_AUTHOR_DATE: '2026-02-01T09:00:00Z', GIT_COMMITTER_DATE: '2026-02-01T09:00:00Z' } });
  run(['checkout', '-q', '-b', 'feature/wishlist-share', 'integration']);
  fs.writeFileSync(path.join(dir, 'src-share.js'), '// share\n');
  run(['add', '-A']);
  run(['commit', '-q', '-m', 'wip: share the wish list']);
  assert.equal(await git(dir, ['symbolic-ref', '-q', 'refs/remotes/origin/HEAD']), null);
  const { area, project: create } = simulationArea(t, 'roles-581-topic-', dir);
  const project = await create();
  const { profile, evidence } = await area.workflowInterview({ projectId: project.id });
  assert.equal((evidence?.branches?.fixed || []).includes('feature/wishlist-share'), false);
  assert.equal(profile.baseBranch, 'integration');
  assert.equal(profile.releaseBranch, 'prod');
});
