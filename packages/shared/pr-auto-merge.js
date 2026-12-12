// @ts-check
// #422, #810: what blocks a PR/MR's merge and what the run's auto-merge does about it, one rule for the app's
// Merge (packages/engine/domains/run/run-pr.js re-exports these) and the PR monitor (packages/engine/engine/run/
// pr-auto-merge.js, which may not require the domains):
// - mergeBlockers(card): the codes of what blocks the merge, in order (draft, ci_failed, ci_running, ci_manual,
//   changes_requested, approvals_missing, conflict; computing (#692: GitHub is still computing the mergeability,
//   never a protection); protection: open with none of them, a branch rule blocks it;
//   unknown). Unanswered comments do not block by themselves: the platform's state says when a rule makes them block;
// - BLOCKER_WORDS[code](card): each code in the engine's English words, with its details (failed jobs, reviewers);
// - autoMergeDecision(card, { enabled, require_review_score, reviewScore, nativeAutoMerge, pending }) → { action,
//   reason? }: 'off' (disabled), 'resolve' (a conflict with the base: #402 / resolve), 'cancel' (CI failed while a
//   native auto-merge is pending: cancel it, then the CI fix path), 'fix' (CI failed otherwise: the CI fix path),
//   'wait' (any other blocker, or the review score below the bar / not there yet), 'merge'. Never a bypass: a
//   branch rule or a missing approval waits like a running CI. The review score is the run's
//   `ctx.vars.review_score`, written by Craftorio's own PR review (#421; until it runs, a minimum keeps waiting).
// - conflictToResolve(card): #667 a conflict with the base on a PR/MR otherwise ready (checks green or running): the
//   run brings the base in by itself (packages/engine/engine/run/pr-conflict.js).

(function (root) {
  'use strict';

  /** @type {Record<string, (card: any) => string>} */
  const BLOCKER_WORDS = {
    draft: () => 'draft',
    ci_failed: ({ ci }) => `CI failed${ci?.failed?.length ? ` (${ci.failed.join(', ')})` : ''}`,
    ci_running: () => 'CI running',
    ci_manual: () => 'CI waits for a manual job',
    changes_requested: ({ review }) => `changes requested${review?.by?.length ? ` by ${review.by.join(', ')}` : ''}`,
    approvals_missing: () => 'approvals missing',
    conflict: () => 'conflict with the base',
    computing: () => 'GitHub is still computing whether it can merge',
    protection: () => 'a branch protection rule',
    unknown: (card) => card.detail || 'an unknown state',
  };

  /** @param {any} card @returns {string[]} */
  function mergeBlockers(card) {
    const b = [];
    const { ci = {}, review = {}, conflicts = {} } = card || {};
    if (card?.state === 'draft') b.push('draft');
    if (ci.status === 'failed' || card?.state === 'failing') b.push('ci_failed');
    if (ci.status === 'running' || (card?.state === 'pending' && ci.status !== 'failed')) b.push('ci_running');
    if (ci.status === 'manual') b.push('ci_manual');
    if (review.status === 'changes_requested') b.push('changes_requested');
    if (review.status === 'required') b.push('approvals_missing');
    if (conflicts.status === 'base' || card?.state === 'conflict') b.push('conflict');
    // #692: an open PR whose mergeability is still being computed waits for it; it is no protection (no bypass)
    if (card?.mergeability === 'computing' && card?.state !== 'ready') b.push('computing');
    if (!b.length && card?.state !== 'ready') b.push(card?.state === 'open' ? 'protection' : 'unknown');
    return [...new Set(b)];
  }

  /**
   * @param {any} card
   * @param {{ enabled?: boolean, require_review_score?: number | null, reviewScore?: number | null,
   *   nativeAutoMerge?: boolean, pending?: boolean }} [opts]
   * @returns {{ action: 'off' | 'resolve' | 'cancel' | 'fix' | 'wait' | 'merge', reason?: string }}
   */
  function autoMergeDecision(card, { enabled, require_review_score: bar, reviewScore, nativeAutoMerge = false, pending = false } = {}) {
    if (!enabled) return { action: 'off' };
    const words = { ci: {}, review: {}, conflicts: {}, ...card };
    const codes = mergeBlockers(card);
    if (codes.includes('conflict')) return { action: 'resolve', reason: BLOCKER_WORDS.conflict(words) };
    if (codes.includes('ci_failed')) return { action: nativeAutoMerge && pending ? 'cancel' : 'fix', reason: BLOCKER_WORDS.ci_failed(words) };
    if (codes.length) return { action: 'wait', reason: codes.map((c) => BLOCKER_WORDS[c](words)).join(', ') };
    if (typeof bar === 'number' && Number.isFinite(bar)) {
      if (typeof reviewScore !== 'number') return { action: 'wait', reason: `waiting for Craftorio's review score (at least ${bar})` };
      if (reviewScore < bar) return { action: 'wait', reason: `review score ${reviewScore} is below ${bar}` };
    }
    return { action: 'merge' };
  }

  /** @param {any} card @returns {boolean} */
  function conflictToResolve(card) {
    const codes = mergeBlockers(card);
    return codes.includes('conflict') && !codes.includes('ci_failed') && card?.state !== 'merged' && card?.state !== 'closed';
  }

  const api = {
    BLOCKER_WORDS,
    autoMergeDecision,
    conflictToResolve,
    mergeBlockers,
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PrAutoMerge = api;
})(typeof window !== 'undefined' ? window : globalThis);
