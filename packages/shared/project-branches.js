// @ts-check
// #588, #611: a project's two fixed branches, the one rule of the engine (packages/engine/domains/project/
// project-branches.js, the run's start in packages/engine/service/seed-runs.js) and the Start panel
// (packages/ui-kit/start-drawer.js renderHotfixBranches): the WORK branch, where runs start from and land, and the
// PRODUCTION branch a version goes up to. Pure, no I/O: each caller passes its own sources, in order.
// - validBranchName(name): a name git would accept (git check-ref-format --branch rules; one starting with `-`
//   would reach `git fetch origin <base>` as an option, SEC-23); packages/engine/engine/base-ref.js re-exports it;
// - cleanBranch(v): such a name, trimmed, else null;
// - pairBranches(workSources, productionSources) → { work, production, twoBranches }: the first clean name of each
//   list; production defaults to work; two branches only when both are set and differ;
// - runBranches(branches, { urgent }) → { from, to, bringTo }: where a run starts, where it lands and where its
//   change is brought afterwards (an urgent fix of a two-branch project: from and to production, then brought to
//   the work branch).
// Browser: window.ProjectBranches; Node: module.exports.

(function (root) {
  'use strict';

  /** @param {unknown} name @returns {boolean} */
  function validBranchName(name) {
    const s = String(name);
    return !!s && !s.startsWith('-') && !/[\0- ~^:?*[\\\x7f]|\.\.|@\{|\/\/|\/\.|^\.|^\/|[/.]$|\.lock$|\.lock\//.test(s) && s !== '@';
  }

  /** @param {unknown} v @returns {string|null} */
  function cleanBranch(v) {
    const s = String(v ?? '').trim();
    return s && validBranchName(s) ? s : null;
  }

  /** @param {unknown[]} list @returns {string|null} */
  const firstClean = (list) => {
    for (const v of list || []) {
      const s = cleanBranch(v);
      if (s) return s;
    }
    return null;
  };

  /**
   * @param {unknown[]} workSources the work branch's sources, first wins
   * @param {unknown[]} productionSources the production branch's sources, first wins (else the work branch)
   * @returns {{ work: string|null, production: string|null, twoBranches: boolean }}
   */
  function pairBranches(workSources, productionSources) {
    const work = firstClean(workSources);
    const production = firstClean(productionSources) || work;
    return { work, production, twoBranches: !!(work && production && production !== work) };
  }

  /**
   * @param {{ work: string|null, production: string|null, twoBranches: boolean }} branches pairBranches'
   * @param {{ urgent?: boolean }} [o] urgent: a fix that cannot wait for the next version
   * @returns {{ from: string|null, to: string|null, bringTo: string|null }}
   */
  function runBranches(branches, { urgent = false } = {}) {
    const { work, production, twoBranches } = branches;
    if (urgent && twoBranches) return { from: production, to: production, bringTo: work };
    return { from: work, to: work, bringTo: null };
  }

  const api = {
    cleanBranch,
    pairBranches,
    runBranches,
    validBranchName,
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ProjectBranches = api;
})(typeof window !== 'undefined' ? window : globalThis);
