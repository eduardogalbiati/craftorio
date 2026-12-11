// @ts-check
// #588 a project's two fixed branches (environment branches): the WORK branch, where runs, the roadmap and pull
// requests start from and land (the project's Base branch, `runDefaults.base_branch`), and the PRODUCTION branch a
// version goes up to (`project.productionBranch`, else the manifest's `branches:`). Any names: they come from the
// project's settings only, never guessed from a branch's name. One branch set (or both the same): everything as with
// one branch.
// - projectBranches(project, { manifest }) → { work, production, twoBranches }
// - runBranches(branches, { urgent }) → { from, to, bringTo }: where a run starts, where it lands and where its change
//   is brought afterwards (an urgent fix: from and to production, then brought to the work branch).

'use strict';

const { savedBase } = require('./project-inputs');
const { validBranchName } = require('../../engine/base-ref');

/** @param {unknown} v @returns {string|null} */
const clean = (v) => {
  const s = String(v ?? '').trim();
  return s && validBranchName(s) ? s : null;
};

/**
 * @param {any} project the project record
 * @param {{ manifest?: { branches?: { work?: string|null, production?: string|null } } | null }} [o] the repository's
 *   manifest (project-manifest.js readManifest), for a project whose record sets no branch
 * @returns {{ work: string|null, production: string|null, twoBranches: boolean }}
 */
function projectBranches(project, { manifest = null } = {}) {
  const declared = manifest?.branches || {};
  const work = clean(savedBase(project)) || clean(declared.work);
  const production = clean(project?.productionBranch) || clean(declared.production) || work;
  return { work, production, twoBranches: !!(work && production && production !== work) };
}

/**
 * @param {{ work: string|null, production: string|null, twoBranches: boolean }} branches projectBranches'
 * @param {{ urgent?: boolean }} [o] urgent: a fix that cannot wait for the next version
 * @returns {{ from: string|null, to: string|null, bringTo: string|null }}
 */
function runBranches(branches, { urgent = false } = {}) {
  const { work, production, twoBranches } = branches;
  if (urgent && twoBranches) return { from: production, to: production, bringTo: work };
  return { from: work, to: work, bringTo: null };
}

module.exports = {
  projectBranches,
  runBranches,
};
