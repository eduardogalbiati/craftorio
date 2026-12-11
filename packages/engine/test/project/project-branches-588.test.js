// #588 two fixed branches per project: the WORK branch (runs, roadmap and PRs land there; runDefaults.base_branch)
// and the PRODUCTION branch (project.productionBranch, or the manifest's `branches:`). Any names, never inferred
// from a branch name; one branch configured = everything as today.
// Seams: domains/project/project-branches.js projectBranches / runBranches (new), projects.js updateProject
// (productionBranch kept, an invalid name refused), project-manifest.js parseManifest (`branches:`), i18n.
// Acceptance tests, written first.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { parseManifest } = require('../../domains/project/project-manifest');
const projects = require('../../domains/project/projects');
const { fixture, git } = require('../worktree-helpers');
const { makeService } = require('../service/helpers');

const load = () => {
  delete require.cache[require.resolve('../../domains/project/project-branches')];
  return require('../../domains/project/project-branches');
};

const project = (base, production) => ({ id: 'p', name: 'P', runDefaults: base ? { base_branch: base } : null, ...(production ? { productionBranch: production } : {}) });

// ---- projectBranches ------------------------------------------------------------------------------

test('#588 projectBranches: only the work branch set is one branch, as today', () => {
  assert.deepEqual(load().projectBranches(project('main')), { work: 'main', production: 'main', twoBranches: false });
});

test('#588 projectBranches: the same branch for work and production is one branch', () => {
  assert.deepEqual(load().projectBranches(project('main', 'main')), { work: 'main', production: 'main', twoBranches: false });
});

for (const [work, production] of [['hml', 'prod'], ['staging', 'master'], ['qa', 'release'], ['develop', 'main']]) {
  test(`#588 projectBranches: work ${work} and production ${production} are returned as they are named`, () => {
    assert.deepEqual(load().projectBranches(project(work, production)), { work, production, twoBranches: true });
  });
}

test('#588 projectBranches: without a production setting on the record, the manifest\'s branches are used', () => {
  const manifest = { branches: { work: 'dev', production: 'prod' } };
  assert.deepEqual(load().projectBranches(project(null), { manifest }), { work: 'dev', production: 'prod', twoBranches: true });
});

test('#588 projectBranches: a work branch named develop with no production setting stays one branch (no name inference)', () => {
  assert.deepEqual(load().projectBranches(project('develop')), { work: 'develop', production: 'develop', twoBranches: false });
});

// ---- runBranches ----------------------------------------------------------------------------------

test('#588 projectBranches: an empty Base branch pairs the repository\'s default branch with the production setting', () => {
  assert.deepEqual(load().projectBranches({ runDefaults: {}, productionBranch: 'prod' }, { base: 'trunk' }), { work: 'trunk', production: 'prod', twoBranches: true });
});

test('#588 projectBranches: an empty Base branch whose default branch is production is one branch', () => {
  assert.deepEqual(load().projectBranches({ runDefaults: {}, productionBranch: 'main' }, { base: 'main' }), { work: 'main', production: 'main', twoBranches: false });
});

test('#588 runBranches: a normal run starts from and lands on the work branch', () => {
  assert.deepEqual(load().runBranches({ work: 'hml', production: 'prod', twoBranches: true }), { from: 'hml', to: 'hml', bringTo: null });
});

test('#588 runBranches: an urgent fix starts from production, lands there and is brought to the work branch', () => {
  assert.deepEqual(load().runBranches({ work: 'hml', production: 'prod', twoBranches: true }, { urgent: true }), { from: 'prod', to: 'prod', bringTo: 'hml' });
});

test('#588 runBranches: with one branch an urgent fix runs as today', () => {
  assert.deepEqual(load().runBranches({ work: 'main', production: 'main', twoBranches: false }, { urgent: true }), { from: 'main', to: 'main', bringTo: null });
});

// ---- the manifest ---------------------------------------------------------------------------------

test('#588 parseManifest: `branches:` declares the work and production branches', () => {
  const m = parseManifest('branches:\n  work: develop\n  production: main\n');
  assert.deepEqual(m.branches, { work: 'develop', production: 'main' });
});

// ---- the project record ---------------------------------------------------------------------------

async function createdProject(t) {
  const f = fixture(t, 'canonical');
  if (!f) return t.skip('no canonical path spelling on this machine');
  git(f.repo, 'checkout', '-q', '-b', 'develop');
  git(f.repo, 'push', '-q', '-u', 'origin', 'develop');
  const { service, api } = makeService(t);
  const p = await api['projects:create']({ name: 'Branches588', folder: f.repo });
  return { dir: service.workspace().projects, id: p.id };
}

test('#588 updateProject keeps the production branch', async (t) => {
  const { dir, id } = await createdProject(t);
  projects.updateProject(dir, id, { productionBranch: 'main' });
  assert.equal(projects.readProject(dir, id).productionBranch, 'main');
});

test('#588 updateProject does not store an invalid branch name as the production branch', async (t) => {
  const { dir, id } = await createdProject(t);
  try { projects.updateProject(dir, id, { productionBranch: 'bad name..x' }); } catch { /* refusing is fine */ }
  assert.notEqual(projects.readProject(dir, id).productionBranch, 'bad name..x');
});

// ---- i18n -----------------------------------------------------------------------------------------

test('#588 the production branch setting has a label in English and Portuguese', () => {
  for (const lang of ['en', 'pt-BR']) {
    const strings = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'shared', 'i18n', `${lang}.json`), 'utf8'));
    assert.equal(typeof strings['project.settings_production_branch'], 'string', lang);
    assert.ok(strings['project.settings_production_branch'].trim(), `${lang} not empty`);
  }
});
