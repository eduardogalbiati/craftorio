// #588 a version goes from the work branch to the production branch: packages/engine/domains/releases/release-production.js.
// divergence (production changed by hand, reported before anything), whatGoesUp (what the person sees before Ship),
// landingMethod (PR when production is protected / the team works by PR), shipToProduction (exactly the tested
// commit lands on production, then the tag; never forced; a refusal leaves both branches as they were; a restart
// resumes) and bringBack (an urgent fix landed on production is brought to the work branch).
// Real git on a bare origin (test/releases/env-branches-helpers.js), any branch names. Acceptance tests, written first.
const test = require('node:test');
const assert = require('node:assert/strict');
const { twoBranchRepo, remoteHead, remoteTag, onWork, onProduction, protect, isAncestor, git } = require('./env-branches-helpers');

const load = () => {
  delete require.cache[require.resolve('../../domains/releases/release-production')];
  return require('../../domains/releases/release-production');
};

const codeOf = (promise) => promise.then(() => null, (e) => e.code);

// ---- divergence -----------------------------------------------------------------------------------

test('#588 divergence: production behind the work branch is not diverged', async (t) => {
  const { divergence } = load();
  const f = twoBranchRepo(t, { work: 'hml', production: 'prod' });
  onWork(f, 'a1.txt', 'feat: cart');
  const out = await divergence({ repo: f.repo, work: 'hml', production: 'prod' });
  assert.equal(out.diverged, false);
  assert.deepEqual(out.commits, []);
});

test('#588 divergence: a commit made by hand on production is reported with its sha and subject', async (t) => {
  const { divergence } = load();
  const f = twoBranchRepo(t, { work: 'staging', production: 'master' });
  onWork(f, 'a1.txt', 'feat: cart');
  const sha = onProduction(f, 'h.txt', 'hotfix made by hand');
  const out = await divergence({ repo: f.repo, work: 'staging', production: 'master' });
  assert.equal(out.diverged, true);
  assert.deepEqual(out.commits.map((c) => [c.sha, c.subject]), [[sha, 'hotfix made by hand']]);
});

// ---- whatGoesUp -----------------------------------------------------------------------------------

test('#588 whatGoesUp: the commits on the work branch not yet on production, and to which branch they go', async (t) => {
  const { whatGoesUp } = load();
  const f = twoBranchRepo(t, { work: 'qa', production: 'release' });
  const a = onWork(f, 'a1.txt', 'feat: cart');
  const b = onWork(f, 'a2.txt', 'fix: totals');
  const out = await whatGoesUp({ repo: f.repo, work: 'qa', production: 'release' });
  assert.equal(out.from, 'qa');
  assert.equal(out.to, 'release');
  assert.deepEqual(out.commits.map((c) => `${c.sha} ${c.subject}`).sort(), [`${a} feat: cart`, `${b} fix: totals`].sort());
});

// ---- landingMethod --------------------------------------------------------------------------------

test('#588 landingMethod: a pull request when production is protected', () => {
  assert.equal(load().landingMethod({ productionProtected: true, byPullRequest: false }), 'pull_request');
});

test('#588 landingMethod: a pull request when the team works by PR', () => {
  assert.equal(load().landingMethod({ productionProtected: false, byPullRequest: true }), 'pull_request');
});

test('#588 landingMethod: a merge when production is open and the team does not work by PR', () => {
  assert.equal(load().landingMethod({ productionProtected: false, byPullRequest: false }), 'merge');
});

// ---- shipToProduction -----------------------------------------------------------------------------

test('#588 shipToProduction: production ends at exactly the tested work commit, the tag points at it, work is unchanged', async (t) => {
  const { shipToProduction } = load();
  const f = twoBranchRepo(t, { work: 'hml', production: 'prod' });
  onWork(f, 'a1.txt', 'feat: cart');
  const tested = onWork(f, 'v.txt', 'chore: version 1.4.0 and notes');
  await shipToProduction({ repo: f.repo, work: 'hml', production: 'prod', tag: 'v1.4.0', expect: tested });
  assert.equal(remoteHead(f, 'prod'), tested, 'origin/prod is the tested commit');
  assert.equal(remoteTag(f, 'v1.4.0'), tested, 'the tag is on that same commit');
  assert.equal(remoteHead(f, 'hml'), tested, 'origin/hml unchanged');
});

test('#588 shipToProduction: diverged branches are refused before anything, nothing forced, no tag', async (t) => {
  const { shipToProduction } = load();
  const f = twoBranchRepo(t, { work: 'staging', production: 'master' });
  const tested = onWork(f, 'a1.txt', 'feat: cart');
  const byHand = onProduction(f, 'h.txt', 'hotfix made by hand');
  const code = await codeOf(shipToProduction({ repo: f.repo, work: 'staging', production: 'master', tag: 'v2.0.0', expect: tested }));
  assert.equal(code, 'diverged');
  assert.equal(remoteHead(f, 'master'), byHand, 'origin/master as it was');
  assert.equal(remoteHead(f, 'staging'), tested, 'origin/staging as it was');
  assert.equal(remoteTag(f, 'v2.0.0'), '', 'no tag');
});

test('#588 shipToProduction: a work branch that moved since the check is refused, production and tag untouched', async (t) => {
  const { shipToProduction } = load();
  const f = twoBranchRepo(t, { work: 'hml', production: 'prod' });
  const before = remoteHead(f, 'prod');
  const tested = onWork(f, 'a1.txt', 'feat: cart');
  onWork(f, 'a2.txt', 'feat: pushed after the check');
  const code = await codeOf(shipToProduction({ repo: f.repo, work: 'hml', production: 'prod', tag: 'v1.4.0', expect: tested }));
  assert.equal(code, 'moved');
  assert.equal(remoteHead(f, 'prod'), before);
  assert.equal(remoteTag(f, 'v1.4.0'), '');
});

test('#588 shipToProduction: a refused production push leaves both branches as they were and no tag on origin', async (t) => {
  const { shipToProduction } = load();
  const f = twoBranchRepo(t, { work: 'hml', production: 'prod' });
  const before = remoteHead(f, 'prod');
  const tested = onWork(f, 'a1.txt', 'feat: cart');
  protect(f);
  const code = await codeOf(shipToProduction({ repo: f.repo, work: 'hml', production: 'prod', tag: 'v1.4.0', expect: tested }));
  assert.equal(code, 'push_refused');
  assert.equal(remoteHead(f, 'prod'), before, 'origin/prod as it was');
  assert.equal(remoteHead(f, 'hml'), tested, 'origin/hml as it was');
  assert.equal(remoteTag(f, 'v1.4.0'), '', 'no tag');
});

test('#588 shipToProduction: restarted after production landed but before the tag, it only pushes the tag', async (t) => {
  const { shipToProduction } = load();
  const f = twoBranchRepo(t, { work: 'hml', production: 'prod' });
  const tested = onWork(f, 'a1.txt', 'feat: cart');
  git(f.repo, 'push', '-q', 'origin', `${tested}:refs/heads/prod`); // the first attempt stopped here
  const out = await shipToProduction({ repo: f.repo, work: 'hml', production: 'prod', tag: 'v1.4.0', expect: tested });
  assert.deepEqual({ landed: out.landed, tagged: out.tagged, resumed: out.resumed }, { landed: true, tagged: true, resumed: true });
  assert.equal(remoteHead(f, 'prod'), tested);
  assert.equal(remoteTag(f, 'v1.4.0'), tested);
});

test('#588 shipToProduction: calling it again once everything landed is harmless', async (t) => {
  const { shipToProduction } = load();
  const f = twoBranchRepo(t, { work: 'hml', production: 'prod' });
  const tested = onWork(f, 'a1.txt', 'feat: cart');
  const args = { repo: f.repo, work: 'hml', production: 'prod', tag: 'v1.4.0', expect: tested };
  await shipToProduction(args);
  await shipToProduction(args);
  assert.equal(remoteHead(f, 'prod'), tested);
  assert.equal(remoteTag(f, 'v1.4.0'), tested);
});

// ---- bringBack ------------------------------------------------------------------------------------

test('#588 bringBack: an urgent fix landed on production is brought to the work branch without losing its work', async (t) => {
  const { bringBack } = load();
  const f = twoBranchRepo(t, { work: 'staging', production: 'master' });
  const workOnly = onWork(f, 'a1.txt', 'feat: not released yet');
  const fix = onProduction(f, 'fix.txt', 'fix: urgent');
  await bringBack({ repo: f.repo, from: 'master', to: 'staging' });
  assert.equal(isAncestor(f, fix, 'staging'), true, 'the fix is on origin/staging');
  assert.equal(isAncestor(f, workOnly, 'staging'), true, 'staging kept its own commit (never forced)');
  assert.equal(remoteHead(f, 'master'), fix, 'production unchanged');
});
