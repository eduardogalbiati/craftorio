// #588 the bundled workflows take the production branch (and an urgent fix) as inputs; no workflow or #588 module
// looks for a branch by its NAME (develop, staging, hml...): names come from the project's settings.
// workflows/release.yaml, workflows/fix.yaml, domains/releases/release-production.js, domains/project/project-branches.js.
const test = require('node:test');
const { describe } = test;
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const inputsOf = (rel) => yaml.load(read(rel)).inputs || {};

const NAMES = '(develop|staging|homolog|hml|dev)';

test('#588 release.yaml takes a production_branch input, empty by default', () => {
  const input = inputsOf('workflows/release.yaml').production_branch;
  assert.ok(input, 'inputs.production_branch');
  assert.equal(input.default ?? '', '');
});

// the existing Hotfix switch is the urgent fix: one switch, never a second one for the same case (review of #588)
test('#588 fix.yaml has one switch for an urgent fix: hotfix, a boolean off by default, and no separate urgent input', () => {
  const inputs = inputsOf('workflows/fix.yaml');
  assert.ok(inputs.hotfix, 'inputs.hotfix');
  assert.equal(inputs.hotfix.type, 'boolean');
  assert.equal(inputs.hotfix.default, false);
  assert.equal('urgent' in inputs, false, 'inputs.urgent duplicates inputs.hotfix');
});

test('#588 fix.yaml starts a hotfix of a two-branch project from the production branch', () => {
  const wf = yaml.load(read('workflows/fix.yaml'));
  const base = String(wf.orchestrator?.worktree?.base ?? '');
  assert.match(base, /inputs\.hotfix/, 'worktree.base decides on inputs.hotfix');
  assert.match(base, /inputs\.production_branch/, 'worktree.base uses inputs.production_branch');
});

test('#588 fix.yaml takes a production_branch input', () => {
  assert.ok(inputsOf('workflows/fix.yaml').production_branch, 'inputs.production_branch');
});

// the production_diverged gate of release.yaml: said right after the version, before any suite; Bring them merges
// production into the release's branch and a failure (a conflict) comes back to the gate; Stop ends with nothing done
const releaseStep = (id) => yaml.load(read('workflows/release.yaml')).steps.find((s) => s.id === id);

test('#588 release.yaml says a diverged production right after the version, before the suites', () => {
  const version = releaseStep('version');
  const first = version.transitions[0];
  assert.equal(first.goto, 'production_diverged');
  assert.match(String(first.when), /inputs\.production_branch/);
  assert.equal(version.transitions.at(-1).goto, 'notes', 'otherwise the release goes on to its notes and suites');
});

// the version step's first `when:` evaluated on a real clone (bare origin): true only when origin's production has
// commits the release's checkout has not
describe('#588 release.yaml\'s diverged-production condition, evaluated', () => {
  const { evalExpr } = require('../../engine/run/templates');
  const { twoBranchRepo, onProduction, onWork, git } = require('./env-branches-helpers');
  const when = () => String(releaseStep('version').transitions[0].when);
  const scope = (f, production) => ({ inputs: { base_branch: 'develop', production_branch: production }, worktree_dir: f.repo });

  test('is true when production got a commit by hand', (t) => {
    const f = twoBranchRepo(t);
    if (!f) return;
    onProduction(f, 'hand.txt', 'fix: by hand');
    git(f.repo, 'fetch', '-q', 'origin');
    assert.equal(evalExpr(when(), scope(f, 'main')), true);
  });

  test('is false when production only has what the work branch has', (t) => {
    const f = twoBranchRepo(t);
    if (!f) return;
    onWork(f, 'feature.txt', 'feat: feature');
    git(f.repo, 'fetch', '-q', 'origin');
    assert.equal(evalExpr(when(), scope(f, 'main')), false);
  });

  test('is false for a project with one branch (no production_branch, or the same as the base)', (t) => {
    const f = twoBranchRepo(t);
    if (!f) return;
    onProduction(f, 'hand.txt', 'fix: by hand');
    git(f.repo, 'fetch', '-q', 'origin');
    assert.equal(evalExpr(when(), scope(f, '')), false);
    assert.equal(evalExpr(when(), scope(f, 'develop')), false);
  });
});

test('#588 release.yaml\'s production_diverged is a human gate offering Bring them and Stop', () => {
  const gate = releaseStep('production_diverged');
  assert.equal(gate.type, 'human_approval');
  assert.deepEqual(gate.choices.map((c) => c.id).sort(), ['bring', 'stop']);
});

test('#588 Bring them merges production into the release, never forced, and a conflict comes back to the gate', () => {
  const bring = releaseStep('production_diverged').transitions.find((tr) => /'bring'/.test(String(tr.when)));
  assert.match(String(bring.action), /git merge\b/);
  assert.match(String(bring.action), /origin\/\{\{ inputs\.production_branch/);
  assert.doesNotMatch(String(bring.action), /--force|reset --hard|push/);
  assert.equal(bring.goto, 'notes');
  assert.equal(bring.on_error, 'production_diverged');
});

test('#588 Stop at production_diverged ends the run with nothing merged', () => {
  const stop = releaseStep('production_diverged').transitions.find((tr) => /'stop'/.test(String(tr.when)));
  assert.equal(stop.goto, 'end');
  assert.equal(stop.action, undefined);
});

// fix.yaml has a step named `develop`: only a branch reference counts there (origin/x, refs/heads/x, checkout x, branch: x)
test('#588 release.yaml and fix.yaml reference no branch by a hard-coded name', () => {
  const ref = new RegExp(`(origin/|refs/heads/|checkout\\s+(-b\\s+)?|branch\\s*[:=]\\s*["']?)${NAMES}\\b`, 'i');
  for (const rel of ['workflows/release.yaml', 'workflows/fix.yaml']) assert.doesNotMatch(read(rel), ref, rel);
  for (const rel of ['workflows/release.yaml', 'workflows/fix.yaml']) {
    for (const [name, input] of Object.entries(inputsOf(rel))) assert.doesNotMatch(String(input?.default ?? ''), new RegExp(`^${NAMES}$`, 'i'), `${rel} ${name}`);
  }
});

test('#588 the production and branches modules name no branch', () => {
  const word = new RegExp(`\\b${NAMES}\\b`, 'i');
  for (const rel of ['packages/engine/domains/releases/release-production.js', 'packages/engine/domains/project/project-branches.js']) {
    assert.doesNotMatch(read(rel), word, rel);
  }
});
