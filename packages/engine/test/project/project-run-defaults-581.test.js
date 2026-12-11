// #581: the run defaults follow how the team works: the work's base is the branch work enters (develop in Git
// Flow, profile.baseBranch), never the production branch by habit; an existing project's saved settings never
// change; a folder with no repository and no test is given no invented test command.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { runDefaultsWith } = require('../../domains/project/project-run-defaults');
const { makeCase } = require('../fixtures/team-repos');

function tmp(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return dir;
}

const built = (t, name) => {
  const dir = tmp(t, `rd-581-${name}-`);
  makeCase(name, dir, { cfgDir: tmp(t, 'rd-581-gitcfg-') });
  return dir;
};

test('#581 Git Flow: the base branch is the profile\'s work branch (develop), not the default main', (t) => {
  const folder = built(t, 'git-flow');
  const out = runDefaultsWith({ project: { folder }, profile: { mode: 'remote', baseBranch: 'develop', releaseBranch: 'main' }, defaultBranch: 'main' });
  assert.equal(out.base_branch, 'develop');
});

test('#581 an existing project\'s saved base branch is kept over the profile\'s', (t) => {
  const folder = built(t, 'git-flow');
  const project = { folder, runDefaults: { base_branch: 'main' } };
  const out = runDefaultsWith({ project, profile: { mode: 'remote', baseBranch: 'develop' }, defaultBranch: 'main' });
  assert.equal(out.base_branch, 'main');
});

test('#581 a profile with no base branch known keeps the repository\'s default branch', (t) => {
  const folder = built(t, 'github-flow');
  const out = runDefaultsWith({ project: { folder }, profile: { mode: 'remote', baseBranch: null }, defaultBranch: 'main' });
  assert.equal(out.base_branch, 'main');
});

test('#581 a folder with no repository and no test gets no test command (never python -m pytest)', (t) => {
  const folder = built(t, 'no-repo-no-test');
  const out = runDefaultsWith({ project: { folder }, profile: null, defaultBranch: null });
  assert.equal(out.test_command, '');
});
