// @ts-check
// #358 the local <base> brought up to date with origin/<base> (`git pull --rebase`), nothing pushed: the engine's
// part of local-push.js's "Update and push" (domains/local/local-push.js updateAndPush, the Roadmap's banner),
// also used by sdlc-record's push_docs in Remote mode (docs-push.js pushDocs `update`) before its content check
// and push.
// - defaultBase(repo) (git-exec.js, through worktree.js) → the repository's default branch: origin/HEAD, else the
//   branch checked out, else null (#579: never main by habit; NO_BASE, what a caller says then).
// - updateBase({ repo, base? }) → { root, base } | { root, base, conflict: true, files, checkout, error }: runs where
//   <base> is checked out (refused when that checkout has uncommitted changes to tracked files), or in a temporary
//   worktree when it is checked out nowhere. A conflict aborts the rebase: <base> keeps every local commit, and the
//   conflicting files are returned; any other error (no remote, no network, no credentials) is thrown.
// - rewindToOrigin({ repo, base, branch }) (#370) → { ok, from, onto, checkout } | { ok: false, reason }: a Local run's
//   push_main rejected because origin moved puts the local <base> back on the fetched origin/<base> (only when the
//   run's branch holds every local commit), so resolve_merge rebases the run onto it and the push goes again.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  defaultBase,
  FETCH_TIMEOUT_MS,
  git,
  identityArgs,
  listWorktrees,
  repoRoot,
} = require('./worktree');

const tryGit = (/** @type {any[]} */ ...a) => git(...a).catch(() => null);
// A read-only query asked twice before a ref counts as missing: a git process that dies without a
// word while the machine is busy (seen under the full test suite on Windows) is not a missing branch.
const refExists = async (/** @type {string} */ repo, /** @type {string} */ ref) => {
  const args = ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`];
  return !!((await tryGit(args, repo)) || (await tryGit(args, repo)));
};

// #579: what a caller says when it cannot tell the repository's base branch
const NO_BASE = 'Craftorio cannot tell which branch this repository works on (no origin/HEAD, a detached HEAD): set the project\'s Base branch in its Settings (Run defaults).';

/**
 * @param {{ repo: string, base?: string|null }} opts
 * @returns {Promise<{ root: string, base: string, conflict?: boolean, files?: string[], checkout?: string|null, error?: string }>}
 */
async function updateBase({ repo, base = null }) {
  const root = await repoRoot(repo);
  if (!root) throw new Error(`${repo || '(no folder)'} is not a git repository.`);
  base = base || await defaultBase(root);
  if (!base) throw new Error(NO_BASE);
  if (!(await refExists(root, `refs/heads/${base}`))) throw new Error(`The local branch ${base} does not exist.`);
  const checkout = (await listWorktrees(root)).find((w) => w.branch === base);
  if (checkout && await tryGit(['status', '--porcelain', '--untracked-files=no'], checkout.dir)) {
    throw new Error(`${checkout.dir} has uncommitted changes on ${base}; commit or stash them, then update again.`);
  }
  let dir = checkout?.dir;
  let temp = null;
  if (!dir) {
    temp = fs.mkdtempSync(path.join(os.tmpdir(), 'craftorio-push-'));
    await git(['worktree', 'add', temp, base], root);
    dir = temp;
  }
  try {
    try {
      await git([...(await identityArgs(root)), 'pull', '--rebase', '--no-autostash', 'origin', base], dir, { timeout: FETCH_TIMEOUT_MS, auth: true });
    } catch (e) {
      const files = ((await tryGit(['diff', '--name-only', '--diff-filter=U'], dir)) || '').split('\n').filter(Boolean);
      await tryGit(['rebase', '--abort'], dir); // back to the local commits as they were
      if (!files.length) throw e; // not a conflict (network, auth): the caller shows the error
      return {
        root, base, conflict: true, files, checkout: checkout?.dir || null,
        error: `The local ${base} conflicts with origin/${base} in ${files.join(', ')}. The update was undone: the local ${base} still has every local commit.`,
      };
    }
  } finally {
    if (temp) {
      await tryGit(['worktree', 'remove', '--force', temp], root);
      fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
      await tryGit(['worktree', 'prune'], root);
    }
  }
  return { root, base };
}

/**
 * #370: a run's push was rejected because origin/<base> moved while it worked. The local <base> goes back to
 * origin/<base> (fetched again), so the run's branch can be rebased onto it (resolve_merge), merged and pushed
 * again, and the local <base> ends equal to origin/<base>. Nothing is lost: only when every commit of the local
 * <base> is on the run's branch (<base> an ancestor of it). Where <base> is checked out, `reset --keep` (refused
 * over uncommitted changes to tracked files, the owner's work); checked out nowhere, update-ref (compare-and-swap).
 * Never a push, never another branch.
 * @param {{ repo: string, base: string, branch: string }} o branch: the run's branch, merged into <base>
 * @returns {Promise<{ ok: boolean, from?: string, onto?: string, checkout?: string|null, reason?: string }>}
 *   onto: origin/<base>'s commit the local <base> now is; reason: why <base> was left as it was
 */
async function rewindToOrigin({ repo, base, branch }) {
  const root = await repoRoot(repo);
  if (!root) return { ok: false, reason: `${repo || '(no folder)'} is not a git repository.` };
  const keep = (/** @type {string} */ why) => ({ ok: false, reason: `${why} The local ${base} was left as it was.` });
  try {
    await git(['fetch', '--end-of-options', 'origin', base], root, { timeout: FETCH_TIMEOUT_MS, auth: true });
  } catch (/** @type {any} */ e) {
    return keep(`Could not fetch origin/${base} (${e.message.split('\n')[0]}).`);
  }
  const from = await tryGit(['rev-parse', '--verify', '--quiet', `refs/heads/${base}^{commit}`], root);
  const onto = await tryGit(['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${base}^{commit}`], root);
  if (!from || !onto) return keep(`${from ? `origin/${base}` : `The local ${base}`} not found.`);
  if (from === onto) return { ok: true, from, onto, checkout: null };
  const kept = branch && await git(['merge-base', '--is-ancestor', `refs/heads/${base}`, `refs/heads/${branch}`], root).then(() => true, () => false);
  if (!kept) return keep(`The local ${base} has commits that are not on ${branch || 'the run\'s branch'} (another local merge?).`);
  const checkout = (await listWorktrees(root)).find((w) => w.branch === base);
  try {
    if (checkout) {
      if (await tryGit(['status', '--porcelain', '--untracked-files=no'], checkout.dir)) {
        return keep(`${checkout.dir} has uncommitted changes on ${base}: commit or stash them.`);
      }
      await git(['reset', '-q', '--keep', onto], checkout.dir);
    } else {
      await git(['update-ref', `refs/heads/${base}`, onto, from], root);
    }
  } catch (/** @type {any} */ e) {
    return keep(`Could not move it onto origin/${base} (${e.message.split('\n')[0]}).`);
  }
  return { ok: true, from, onto, checkout: checkout?.dir || null };
}

module.exports = {
  defaultBase,
  NO_BASE,
  rewindToOrigin,
  updateBase,
};
