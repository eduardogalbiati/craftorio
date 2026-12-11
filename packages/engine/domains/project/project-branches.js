// @ts-check
// #588 a project's two fixed branches (environment branches): the WORK branch, where runs, the roadmap and pull
// requests start from and land (the project's Base branch, `runDefaults.base_branch`), and the PRODUCTION branch a
// version goes up to (`project.productionBranch`, else the manifest's `branches:`). Any names: they come from the
// project's settings only, never guessed from a branch's name. One branch set (or both the same): everything as with
// one branch. The rule itself (pairBranches, runBranches, cleanBranch) lives in packages/shared/project-branches.js,
// shared with the Start panel (#611); this module only names the project's sources.
// - projectBranches(project, { manifest, base }) → { work, production, twoBranches }; `base`: the work branch the
//   caller already resolved (projectBaseBranch: the saved Base branch, the manifest's, else the repository's default),
//   so an empty Base branch still pairs the repository's default branch with the production setting
// - runBranches(branches, { urgent }) → { from, to, bringTo }: where a run starts, where it lands and where its change
//   is brought afterwards (an urgent fix: from and to production, then brought to the work branch).
// - cleanBranch(v): a branch name git accepts, trimmed, else null (projects.js stores productionBranch with it)

'use strict';

const { savedBase } = require('./project-inputs');
const {
  cleanBranch,
  pairBranches,
  runBranches,
} = require('@craftorio/shared/project-branches');

/**
 * @param {any} project the project record
 * @param {{ manifest?: { branches?: { work?: string|null, production?: string|null } } | null, base?: string|null }} [o]
 *   manifest: the repository's manifest (project-manifest.js readManifest), for a project whose record sets no branch;
 *   base: the work branch already resolved by the caller (the repository's default when nothing is set)
 * @returns {{ work: string|null, production: string|null, twoBranches: boolean }}
 */
function projectBranches(project, { manifest = null, base = null } = {}) {
  const declared = manifest?.branches || {};
  return pairBranches([savedBase(project), declared.work, base], [project?.productionBranch, declared.production]);
}

module.exports = {
  cleanBranch,
  projectBranches,
  runBranches,
};
