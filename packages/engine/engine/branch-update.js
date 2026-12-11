// @ts-check
// A local branch brought up to its origin, when that is safe: the rule shared by the project's default branch
// (#137/#169, domains/project/default-branch-update.js updateDefaultBranch, which words it for the Architecture
// report) and the clone of a project's documents repository at a run's start (#609, engine/issue-contract.js
// refreshClone).
// updateBranch(folder, branch) compares the local `branch` with origin (worktree.js checkLocalBase, which fetches)
// and fast-forwards it (fastForwardBase) only when it is simply behind, checked out and clean (tracked files).
// Anything else leaves the checkout exactly as it is (never a reset, a stash or a checkout) and says why.
// Two calls on the same folder and branch at once share one update (they would fight over git's locks).
// → { state, from, to, ahead?, behind?, reason?, current? }: state 'moved' (to is the new tip) | 'equal' | 'ahead' |
// 'no-remote' | 'no-branch' (no local `branch`) | 'not-git' | 'fetch-failed' | 'diverged' | 'other-branch' (current:
// the branch checked out, null on a detached HEAD) | 'dirty' | 'not-moved'. Rejects when git fails on the way.

'use strict';

const {
  checkLocalBase,
  currentBranch,
  fastForwardBase,
  repoRoot,
  tryGit,
} = require('./worktree');

// the updates in flight, repository root and branch → its promise
const inFlight = new Map();

/**
 * @param {string} folder
 * @param {string} branch
 * @returns {Promise<{ state: string, from: string | null, to: string | null, ahead?: number, behind?: number, reason?: string, current?: string | null }>}
 */
async function updateBranch(folder, branch) {
  const root = await repoRoot(folder);
  if (!root) return { state: 'not-git', from: null, to: null };
  const key = `${root}\n${branch}`;
  if (!inFlight.has(key)) inFlight.set(key, updateRoot(root, branch).finally(() => inFlight.delete(key)));
  return { ...(await inFlight.get(key)) };
}

async function updateRoot(root, branch) {
  const tip = () => tryGit(['rev-parse', '--verify', '--quiet', `refs/heads/${branch}^{commit}`], root);
  const from = await tip();
  if (!from) return { state: 'no-branch', from: null, to: null };
  const check = await checkLocalBase({ repo: root, base: branch });
  if (!check || check.state === 'no-remote') return { state: 'no-remote', from, to: from };
  const { state, ahead, behind } = check;
  if (state !== 'behind') return { state, from, to: from, ahead, behind, ...(check.reason ? { reason: check.reason } : {}) };
  // behind: only a clean checkout of the branch moves
  const current = await currentBranch(root);
  if (current !== branch) return { state: 'other-branch', from, to: from, ahead, behind, current: current || null };
  if (await tryGit(['status', '--porcelain', '--untracked-files=no'], root)) return { state: 'dirty', from, to: from, ahead, behind };
  const moved = await fastForwardBase({ repo: root, base: branch });
  if (!moved.moved) return { state: 'not-moved', from, to: from, ahead, behind, reason: moved.reason };
  return { state: 'moved', from, to: await tip(), ahead, behind };
}

module.exports = {
  updateBranch,
};
