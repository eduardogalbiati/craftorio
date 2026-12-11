// #588 the bundled workflows take the production branch (and an urgent fix) as inputs; no workflow or #588 module
// looks for a branch by its NAME (develop, staging, hml...): names come from the project's settings.
// workflows/release.yaml, workflows/fix.yaml, domains/releases/release-production.js, domains/project/project-branches.js.
const test = require('node:test');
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

test('#588 fix.yaml takes an urgent input, a boolean off by default', () => {
  const input = inputsOf('workflows/fix.yaml').urgent;
  assert.ok(input, 'inputs.urgent');
  assert.equal(input.type, 'boolean');
  assert.equal(input.default, false);
});

test('#588 fix.yaml takes a production_branch input', () => {
  assert.ok(inputsOf('workflows/fix.yaml').production_branch, 'inputs.production_branch');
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
