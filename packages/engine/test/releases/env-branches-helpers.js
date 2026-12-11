// #588 two fixed branches per project (work + production): a throwaway clone with a bare `origin` holding both
// branches at the same commit, built on test/worktree-helpers.js fixture(). Any branch names (hml/prod,
// staging/master...). Registers no test.
const fs = require('fs');
const path = require('path');
const { commit, fixture, git } = require('../worktree-helpers');

/**
 * origin (bare) with <production> and <work> at the same commit; `repo` (the workspace clone) on <work>;
 * `other` (someone else's clone) used to change production "by hand".
 */
function twoBranchRepo(t, { work = 'develop', production = 'main' } = {}) {
  const f = fixture(t, 'canonical');
  if (!f) return t.skip('no canonical path spelling on this machine');
  if (production !== 'main') {
    git(f.repo, 'checkout', '-q', '-b', production);
    git(f.repo, 'push', '-q', '-u', 'origin', production);
  }
  git(f.repo, 'checkout', '-q', '-b', work);
  git(f.repo, 'push', '-q', '-u', 'origin', work);
  git(f.other, 'fetch', '-q', 'origin');
  return { ...f, work, production };
}

// the commit a branch of origin points at; '' when it has none
const remoteHead = (f, branch) => {
  try { return git(f.origin, 'rev-parse', '--verify', '-q', `refs/heads/${branch}`); } catch { return ''; }
};

// the commit a tag of origin points at; '' when there is no such tag
const remoteTag = (f, tag) => {
  try { return git(f.origin, 'rev-parse', '--verify', '-q', `refs/tags/${tag}^{commit}`); } catch { return ''; }
};

// a commit on the work branch, made in the workspace clone and pushed; its sha
function onWork(f, file, msg) {
  git(f.repo, 'checkout', '-q', f.work);
  const sha = commit(f.repo, file, `${file}\n`, msg);
  git(f.repo, 'push', '-q', 'origin', f.work);
  return sha;
}

// a commit pushed straight to production from another clone (an urgent fix, or a change made by hand); its sha.
// The workspace clone is NOT fetched: what is on origin has to be read by the code under test.
function onProduction(f, file, msg) {
  git(f.other, 'fetch', '-q', 'origin');
  git(f.other, 'checkout', '-q', '-B', f.production, `origin/${f.production}`);
  const sha = commit(f.other, file, `${file}\n`, msg);
  git(f.other, 'push', '-q', 'origin', `${f.production}:${f.production}`);
  return sha;
}

// origin refuses every push to refs/heads/<production> (a protected branch)
function protect(f) {
  const hook = path.join(f.origin, 'hooks', 'pre-receive');
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(hook, `#!/bin/sh
while read old new ref; do
  if [ "$ref" = "refs/heads/${f.production}" ]; then echo "${f.production} is protected" >&2; exit 1; fi
done
exit 0
`);
  fs.chmodSync(hook, 0o755);
}

const isAncestor = (f, sha, branch) => {
  try { git(f.origin, 'merge-base', '--is-ancestor', sha, `refs/heads/${branch}`); return true; } catch { return false; }
};

module.exports = { twoBranchRepo, remoteHead, remoteTag, onWork, onProduction, protect, isAncestor, git };
