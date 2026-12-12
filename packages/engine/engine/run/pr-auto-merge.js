// @ts-check
// The run's auto-merge from the PR monitor (#422, split from transitions.js like pr-fix.js): with the project's
// option on (`ctx.auto_merge` = { enabled, method, require_review_score? }: service/seed-runs.js gives it with the
// start's inputs, run/setup.js resolveRunSettings keeps it whatever inputs the workflow declares, #439), each read
// of pollPrMonitor asks `autoMergeStep` what to do with the card (shared/pr-auto-merge.js autoMergeDecision):
// - never in Fork + PR (#738: the run never merges the upstream's PR), on a step with `auto_merge: false` (#613)
//   nor when the account may not merge (the card's merge_options.merge false, the probe's rights): `autoMergeOut`,
//   the run waits as today;
// - green, no review pending → Craftorio merges it itself (the adapter's autoMergeCommand with the project's method,
//   never --admin: branch protection and required reviews stay the platform's); exit 0 → the PR is read again
//   and the step ends as merged; when the repository has the platform's own auto-merge on (the card's
//   `native_auto_merge`) it is requested instead (--auto / merge when the pipeline succeeds) and the run waits;
// - the platform refuses → `refused` with its message on the card; not tried again until the card changes;
// - a red check → the CI fix path (#811 queuePrFix, buildFixRequest's prompt from the failed checks) within
//   MAX_FIX_ROUNDS, after cancelling the platform's auto-merge when it was pending (cancelAutoMergeCommand);
//   a conflict with the base → `conflict`: the run's own PR brings the base in by itself first (#667,
//   run/pr-conflict.js), else it is left to the owner / #402;
// - anything else (CI running, approvals missing, a review score under the bar) → `waiting_checks` with the reason.
//   The review score is `ctx.vars.review_score`, written by Craftorio's own PR review (#421).
// The state rides on the monitor's card (`auto_merge`, every `pr.monitor` event and the step's output).
// #621: the run's PR is a draft until its whole pipeline passed (run/pr-draft.js marks it ready first): a draft
// blocks the merge (autoMergeDecision's `draft` blocker), so the auto-merge waits for "ready", then goes as above.

'use strict';

const { autoMergeDecision } = require('@craftorio/shared/pr-auto-merge');
const { resolvePlatform } = require('@craftorio/shared/platforms');
const { parseTarget } = require('../probes');
const {
  MAX_FIX_ROUNDS,
  buildFixRequest,
} = require('./pr-fix');

const prAutoMergeMethods = {
  // #422: one read's auto-merge → the step to go to (the PR merged: endPrMonitor's), else null (wait as today)
  // whether the run's auto-merge stays out of this read: off, a step's `auto_merge: false` (#613, release.yaml
  // wait_approval: the team approves the version itself), a PR already merged or closed, or no right to merge
  autoMergeOut(step, r, opt) {
    if (!opt?.enabled || step?.auto_merge === false || r.state === 'merged' || r.state === 'closed') return true;
    // the probe's rights (run-pr.js mergeOptions): merge is false with blockers too (CI running…), close is false
    // only when the account may not write (or a fork): either a merge false with no blocker or a close false
    const o = r.merge_options;
    return this.ctx.inputs?.mode === 'fork' || !!(o && (o.close === false || (o.merge === false && !o.blockers?.length)));
  },

  async autoMergeStep(step, st, r, card, base, target, t0) {
    const opt = this.ctx.auto_merge; // #439: the run's own setting, never a workflow input (run/setup.js resolveRunSettings)
    if (this.autoMergeOut(step, r, opt)) return null;
    const was = this.prMonitorCard?.auto_merge || null;
    const pending = was?.state === 'requested';
    const d = autoMergeDecision(r, { ...opt, reviewScore: this.ctx.vars?.review_score, nativeAutoMerge: !!r.native_auto_merge, pending });
    if (d.action === 'off') return null;
    if (d.action === 'wait') return this.noteAutoMerge(card, base, { state: pending ? 'requested' : 'waiting_checks', reason: d.reason });
    if (d.action === 'resolve') return this.noteAutoMerge(card, base, { state: 'conflict', reason: `${d.reason}: the run merges the base in by itself (#667) or you resolve it, then the merge` });
    if (d.action === 'fix') {
      this.noteAutoMerge(card, base, { state: 'waiting_checks', reason: `${d.reason}: the CI fix comes first` });
      return this.autoMergeFix(step, card, d.reason || 'CI failed', 'the run\'s auto-merge waits for every check to pass');
    }
    const t = parseTarget(target);
    if (!t) return null;
    const p = resolvePlatform(t.platform);
    if (d.action === 'cancel') return this.cancelAutoMerge(step, card, base, p, t, d.reason);
    // merge: once per card (a refusal, or a native request, is not repeated until the PR changes)
    if (pending || (was?.state === 'refused' && this.autoMergeRefusedSeen === this.prMonitorSeen)) return null;
    const native = !!r.native_auto_merge;
    const res = await this.autoMergeCommand(p.autoMergeCommand(t, { method: opt.method, native }));
    if (!res.ok) {
      this.autoMergeRefusedSeen = this.prMonitorSeen;
      return this.noteAutoMerge(card, base, { state: 'refused', reason: res.error });
    }
    if (native) return this.noteAutoMerge(card, base, { state: 'requested' });
    this.noteAutoMerge(card, base, { state: 'merged' });
    let again;
    try { again = await this.probe({ probe: 'pr_monitor', target, signal: this.abort.signal, stepId: step.id }); } catch { return null; }
    if (again?.state !== 'merged') return null; // the next read finds it merged
    return this.endPrMonitor(step, st, again, this.notePrMonitorRead(again, base), target, t0);
  },

  // #422: a platform command of the auto-merge through the run's machine adapter (simulated: nothing reaches the
  // platform) → { ok, error? }; never throws
  async autoMergeCommand(c) {
    try {
      const out = await this.machine.prCommand({ cli: c.cli, args: c.args });
      if (Number(out?.exit_code) === 0) return { ok: true };
      return { ok: false, error: String(out?.output || `${c.cli} exited with ${out?.exit_code}`).trim().slice(0, 1000) };
    } catch (e) {
      return { ok: false, error: String(e?.message || e).slice(0, 1000) };
    }
  },

  // #422: a red check while the platform's auto-merge was pending: cancel it, then back to the CI fix path (#811)
  async cancelAutoMerge(step, card, base, p, t, reason) {
    const res = await this.autoMergeCommand(p.cancelAutoMergeCommand(t));
    this.noteAutoMerge(card, base, { state: 'cancelled', reason: res.ok ? reason : `${reason}; the cancel failed: ${res.error}` });
    return this.autoMergeFix(step, card, reason, 'Craftorio cancelled the pending auto-merge');
  },

  // #422: a red check of a run with auto-merge on → a CI fix round (#811 queuePrFix) from the card's failed checks
  // (trusted: the platform's own jobs, quoted as data by buildFixRequest), once per head, within MAX_FIX_ROUNDS
  // (past it the run keeps waiting: the owner asks for more from the card) → null (the next poll runs the round)
  autoMergeFix(step, card, reason, why) {
    const target = this.prMonitorTarget();
    if (!target || this.prFix || this.prFixAsking) return null;
    const head = card.head || null;
    if (head && this.autoMergeFixedHead === head) return null; // this head already had its round
    const round = (this.prFixRounds || 0) + 1;
    if (round - (this.prFixRoundsBack || 0) > MAX_FIX_ROUNDS) {
      this.emitEvent('log', { level: 'info', step_id: step.id, message: `Auto-merge: ${reason}; no fix round sent: the run already took ${MAX_FIX_ROUNDS} fix rounds. It keeps waiting for the merge.` });
      return null;
    }
    const listed = (card.requests || []).filter((/** @type {any} */ q) => q?.kind === 'ci_failed');
    const failed = Array.isArray(card.ci?.failed) && card.ci.failed.length ? card.ci.failed : ['CI'];
    const requests = listed.length ? listed : failed.map((/** @type {any} */ name) => ({ id: `check:${name}`, kind: 'ci_failed', author: null, file: null, line: null, url: target.url || null, body: String(name), trusted: true }));
    const built = buildFixRequest({ requests, ids: requests.map((/** @type {any} */ q) => q.id), round, opening: `asked by the run's auto-merge (${why}): fix the failing checks on the branch and push; the merge is tried again once every check passes` });
    if (!built.ok) return null;
    this.autoMergeFixedHead = head;
    this.queuePrFix(target, round, { prompt: built.prompt, ids: built.sent.map(String), note: '', by: 'auto-merge', requests });
    return null;
  },

  // #422: the auto-merge state on the monitor's card; a change emits `pr.monitor` with it → null (keep waiting)
  noteAutoMerge(card, base, next) {
    const was = card.auto_merge || {};
    card.auto_merge = next;
    if (was.state !== next.state || was.reason !== next.reason) this.emitEvent('pr.monitor', { ...base, ...card });
    return null;
  },
};

module.exports = {
  prAutoMergeMethods,
};
