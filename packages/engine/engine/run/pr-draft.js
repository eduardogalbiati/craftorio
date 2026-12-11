// @ts-check
// #621 every pull request of a run is a draft until its whole pipeline passed (Remote and Fork modes, GitHub and
// GitLab; the owner's decision of 2026-12-11). The steps that open a PR/MR open it with `--draft`
// (fragments/pr-pipeline.yaml ci, pr_open, bring_pr; the version's, release-production.js); where the platform has no
// draft (a private GitHub repository on the free plan, the adapter's draftsUnavailable) it opens ready, saying so.
// - decideDraftPr(pull, { ciOnPrs, waitedMs, givenUp }) → { action, reason?, note? }: what to do with the run's PR at
//   one read, from the adapter's list entry (parsePulls) or the PR monitor's card (run-pr.js fetchPrMonitor), both
//   with `state` (draft) and `ci.status` (none | running | manual | failed | passed):
//   none (not a draft) · stay_draft (the run gave up, `reason`) · ready (every check passed, or no CI on pull
//   requests: `note`, tested on this computer) · back_to_developer (a red check: the CI fix path, still a draft) ·
//   wait (checks running, or none yet within DRAFT_CHECKS_GRACE_MS) · ci_skips_drafts (no check ever started on the
//   draft: `reason` says what to do; the wait is bounded).
// - prDraftMethods (mixed into run/transitions.js, `this` the run): draftStep, at each read of pollPrMonitor before
//   the auto-merge, marks the PR ready (the adapter's requestReadyCommand through machine.prCommand) and keeps the
//   state on the monitor's card (`draft` { state: testing | ready | draft, note?, reason? }, PrCard's State line).
//   The auto-merge waits for "ready" by its own rule (shared/pr-auto-merge.js: a draft blocks the merge).

'use strict';

const { resolvePlatform } = require('@craftorio/shared/platforms');
const { parseTarget } = require('../probes');
const { MAX_FIX_ROUNDS } = require('./pr-fix');

// how long a draft may go with no check at all before the run says its CI skips drafts (10 minutes, wait.grace's)
const DRAFT_CHECKS_GRACE_MS = 10 * 60 * 1000;
const TESTED_HERE = 'tested on this computer: the project\'s CI does not run on pull requests, its suite ran whole before the push';

/** @param {any} pull @returns {boolean} */
const isDraft = (pull) => pull?.draft === true || pull?.state === 'draft';

/**
 * @param {any} pull
 * @param {{ ciOnPrs?: boolean, waitedMs?: number, givenUp?: boolean }} [opts]
 * @returns {{ action: 'none' | 'stay_draft' | 'ready' | 'back_to_developer' | 'wait' | 'ci_skips_drafts', reason?: string, note?: string }}
 */
function decideDraftPr(pull, { ciOnPrs = true, waitedMs = 0, givenUp = false } = {}) {
  if (!isDraft(pull)) return { action: 'none' };
  if (givenUp) return { action: 'stay_draft', reason: 'the run gave up on its checks: the pull request stays a draft until someone fixes them' };
  if (!ciOnPrs) return { action: 'ready', note: TESTED_HERE };
  const status = pull?.ci?.status || 'none';
  if (status === 'passed') return { action: 'ready' };
  if (status === 'failed') return { action: 'back_to_developer', reason: 'a check failed: the developer fixes it, the pull request stays a draft' };
  if (status === 'running' || status === 'manual') return { action: 'wait' };
  if ((Number(waitedMs) || 0) < DRAFT_CHECKS_GRACE_MS) return { action: 'wait' };
  return {
    action: 'ci_skips_drafts',
    reason: `no check started on the draft pull request in ${Math.round(DRAFT_CHECKS_GRACE_MS / 60000)} minutes: the project's CI seems to skip drafts (a condition on draft in its workflow, a branch rule). Let it run on draft pull requests, or mark the pull request ready by hand.`,
  };
}

const prDraftMethods = {
  // #621: one read of the monitor's PR/MR → its draft state on the card; a draft whose pipeline passed is marked
  // ready (once per head). Never throws, never ends the step: the monitor goes on as before.
  /** @this {any} */
  async draftStep(step, st, r, card, base, target) {
    if (r.state === 'merged' || r.state === 'closed') return;
    const ciOnPrs = this.draftCiOnPrs(st);
    if (!isDraft(r)) return this.noteNotDraft(card, base, ciOnPrs);
    const d = this.draftDecision(r, ciOnPrs);
    if (d.action === 'stay_draft' || d.action === 'ci_skips_drafts') {
      this.sayDraftOnce(step, d.action, d.reason);
      return this.noteDraft(card, base, { state: 'draft', reason: d.reason });
    }
    if (d.action !== 'ready') return this.noteDraft(card, base, { state: 'testing' });
    return this.markDraftReady(step, r, card, base, target, d);
  },

  // opened ready (no draft on this repository) or already marked: ready, and where it was tested
  /** @this {any} */
  noteNotDraft(card, base, ciOnPrs) {
    const was = card.draft;
    return this.noteDraft(card, base, { state: 'ready', ...(ciOnPrs ? {} : { note: TESTED_HERE }), ...(was?.state === 'ready' && was.marked ? { marked: true } : {}) });
  },

  // decideDraftPr with the run's clock of "no check yet" and its fix rounds (given up past MAX_FIX_ROUNDS)
  /** @this {any} */
  draftDecision(r, ciOnPrs) {
    const none = !r.ci?.status || r.ci.status === 'none';
    if (none) this.draftNoCheckSince = this.draftNoCheckSince || Date.now();
    else this.draftNoCheckSince = null;
    const givenUp = r.ci?.status === 'failed' && (this.prFixRounds || 0) >= MAX_FIX_ROUNDS;
    return decideDraftPr(r, { ciOnPrs, waitedMs: none ? Date.now() - this.draftNoCheckSince : 0, givenUp });
  },

  // marks the draft ready for review once per head (the adapter's requestReadyCommand)
  /** @this {any} */
  async markDraftReady(step, r, card, base, target, d) {
    const head = card.head || r.head || '';
    if (this.draftReadyHead === (head || target)) return;
    this.draftReadyHead = head || target;
    const t = parseTarget(target);
    const p = t ? resolvePlatform(t.platform) : null;
    if (!t || !p?.requestReadyCommand) return;
    const res = await this.autoMergeCommand(p.requestReadyCommand(t)); // the run's platform command (pr-auto-merge.js)
    if (!res.ok) {
      this.emitEvent('log', { level: 'warn', step_id: step.id, message: `The pull/merge request could not be marked ready for review: ${res.error}. It stays a draft.` });
      return this.noteDraft(card, base, { state: 'draft', reason: `marking it ready failed: ${res.error}` });
    }
    this.emitEvent('log', { level: 'info', step_id: step.id, message: `The pull/merge request is ready for review: ${d.note || 'every check passed on its last commit'}.` });
    card.state = card.state === 'draft' ? 'open' : card.state; // the next read gives the platform's own state
    return this.noteDraft(card, base, { state: 'ready', marked: true, ...(d.note ? { note: d.note } : {}) });
  },

  // whether the project's CI runs on the run's PR: the start's `ci` input when it says (none / release: no), the ci
  // step's `untested` (its wait.no_trigger_output), else the worktree's CI files (ci-triggers.js ciRunsOnPrs)
  /** @this {any} */
  draftCiOnPrs(st) {
    const ci = this.ctx?.inputs?.ci;
    if (ci === 'none' || ci === 'release') return false;
    if (this.ctx?.steps?.ci?.output?.ci_status === 'untested') return false;
    return typeof this.ciRunsOnPrs === 'function' ? this.ciRunsOnPrs(st) : true;
  },

  // the reason a draft stays one, once per kind in the run's log
  /** @this {any} */
  sayDraftOnce(step, kind, reason) {
    this.draftSaid = this.draftSaid || {};
    if (this.draftSaid[kind]) return;
    this.draftSaid[kind] = true;
    this.emitEvent('log', { level: 'warn', step_id: step.id, message: `The pull/merge request stays a draft: ${reason}` });
  },

  // the draft state on the monitor's card; a change emits `pr.monitor` with it (as noteAutoMerge)
  /** @this {any} */
  noteDraft(card, base, next) {
    const was = card.draft || {};
    card.draft = next;
    if (was.state !== next.state || was.reason !== next.reason || was.note !== next.note) this.emitEvent('pr.monitor', { ...base, ...card });
  },
};

module.exports = {
  decideDraftPr,
  DRAFT_CHECKS_GRACE_MS,
  prDraftMethods,
};
