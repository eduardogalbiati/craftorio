// #588 bringFix: a Local hotfix merged into the local production branch is brought to the local work branch
// (fix.yaml's push_main `bring_to`): a fast-forward or a merge, never forced; a conflict or a checkout with
// uncommitted changes leaves the work branch as it was; pushed only when asked. Real clone, bare origin.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { commit } = require('../worktree-helpers');
const { twoBranchRepo, remoteHead, git } = require('./env-branches-helpers');
const { bringFix } = require('../../domains/releases/release-production');

const local = (f, branch) => git(f.repo, 'rev-parse', `refs/heads/${branch}`);
const contains = (f, sha, branch) => {
  try { git(f.repo, 'merge-base', '--is-ancestor', sha, `refs/heads/${branch}`); return true; } catch { return false; }
};

// a commit on a local branch of the workspace clone (not pushed), back on the work branch afterwards; its sha
function onLocal(f, branch, file, text, msg) {
  git(f.repo, 'checkout', '-q', branch);
  const sha = commit(f.repo, file, text, msg);
  git(f.repo, 'checkout', '-q', f.work);
  return sha;
}

test('#588 bringFix fast-forwards the work branch to the fix when it has nothing of its own', async (t) => {
  const f = twoBranchRepo(t);
  if (!f) return;
  const fix = onLocal(f, 'main', 'fix.txt', 'fix\n', 'fix: urgent');
  const out = await bringFix({ repo: f.repo, from: 'main', to: 'develop' });
  assert.equal(out.brought, true);
  assert.equal(local(f, 'develop'), fix);
  assert.equal(fs.existsSync(path.join(f.repo, 'fix.txt')), true, 'the checked-out work branch has the fix');
});

test('#588 bringFix merges the fix into a work branch that has commits of its own, keeping them', async (t) => {
  const f = twoBranchRepo(t);
  if (!f) return;
  const own = onLocal(f, 'develop', 'work.txt', 'work\n', 'feat: on the work branch');
  const fix = onLocal(f, 'main', 'fix.txt', 'fix\n', 'fix: urgent');
  const out = await bringFix({ repo: f.repo, from: 'main', to: 'develop' });
  assert.equal(out.brought, true);
  assert.equal(contains(f, fix, 'develop'), true);
  assert.equal(contains(f, own, 'develop'), true);
});

test('#588 bringFix on a conflict changes nothing and says how to bring it by hand', async (t) => {
  const f = twoBranchRepo(t);
  if (!f) return;
  const own = onLocal(f, 'develop', 'a.txt', 'work side\n', 'feat: a on work');
  onLocal(f, 'main', 'a.txt', 'fix side\n', 'fix: a on production');
  await assert.rejects(bringFix({ repo: f.repo, from: 'main', to: 'develop' }), (e) => e.code === 'conflict' && /git merge main/.test(e.message));
  assert.equal(local(f, 'develop'), own);
});

test('#588 bringFix leaves a checked-out work branch with uncommitted changes as it was', async (t) => {
  const f = twoBranchRepo(t);
  if (!f) return;
  const before = local(f, 'develop');
  onLocal(f, 'main', 'fix.txt', 'fix\n', 'fix: urgent');
  fs.writeFileSync(path.join(f.repo, 'a.txt'), 'not committed\n');
  await assert.rejects(bringFix({ repo: f.repo, from: 'main', to: 'develop' }), (e) => e.code === 'not_moved');
  assert.equal(local(f, 'develop'), before);
  assert.equal(fs.readFileSync(path.join(f.repo, 'a.txt'), 'utf8'), 'not committed\n', 'the uncommitted change stays');
});

test('#588 bringFix with push sends the work branch to origin', async (t) => {
  const f = twoBranchRepo(t);
  if (!f) return;
  const fix = onLocal(f, 'main', 'fix.txt', 'fix\n', 'fix: urgent');
  const out = await bringFix({ repo: f.repo, from: 'main', to: 'develop', push: true });
  assert.equal(out.pushed, true);
  assert.equal(remoteHead(f, 'develop'), fix);
});

test('#588 bringFix without push leaves origin\'s work branch as it was', async (t) => {
  const f = twoBranchRepo(t);
  if (!f) return;
  const before = remoteHead(f, 'develop');
  onLocal(f, 'main', 'fix.txt', 'fix\n', 'fix: urgent');
  await bringFix({ repo: f.repo, from: 'main', to: 'develop' });
  assert.equal(remoteHead(f, 'develop'), before);
});

test('#588 bringFix with the fix already on the work branch brings nothing', async (t) => {
  const f = twoBranchRepo(t);
  if (!f) return;
  const before = local(f, 'develop');
  const out = await bringFix({ repo: f.repo, from: 'main', to: 'develop' });
  assert.equal(out.brought, false);
  assert.equal(local(f, 'develop'), before);
});
