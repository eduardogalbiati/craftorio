// @ts-check
// The output of a Local run's push_main (`type: push_base`, run/machine-steps.js runPushBaseStep, #861), plain
// functions (not WorkflowRun methods: the push_base tests run runPushBaseStep on a run without them):
// - keepsMergeLocal(step, ctx): `push` on the step (a template) says "no": the local base stays unpushed, the run
//   ends merged and the owner pushes it when they want. #573: fragments/local-merge-pipeline.yaml's push_main
//   reads the project's push_after_merge in every workflow that can push, "no" by default; a step with no `push`
//   (a hand-written workflow) still pushes;
// - keptLocalOutput(run, step, base, out): push_main's output when it does not push (the person kept a change whose
//   secrets were not checked here, or keepsMergeLocal), else null;
// - keptLocal(run, step, output): records that choice (ctx.local_push, an action.executed and an info log); a
//   repository with no origin (#73, the machine's git) says so instead, with `no_remote`;
// - pushOutput(r, base, rebasedOnto, out): the step's output from pushBase's result `r` (domains/local/local-push.js):
//   pushed, summary (with the commands to run by hand, #861), reason, rejected; #573 `no_remote` (no origin) and
//   `on_remote` (nothing to push, origin already has it), which the notification tells apart; #370 `rebased_onto` and "<base> had
//   moved: rebased onto <sha> and pushed" once the push after a rejection lands;
// - pushRejected(run, wt, output) (#370): origin/<base> moved, the push was rejected: the local base goes back on the
//   fetched origin/<base> (the machine adapter's rewindBase → base-update.js rewindToOrigin) and the output gets
//   `moved` + `onto` (push_main goes to resolve_merge), or `failed` when it cannot go back;
// - closeLeftOpenIssues(run, step, wt, r, output) (#467): once the push landed, the run's issues of origin's repository
//   (closing-issues.js) a pushed commit closes and still open are closed with a comment naming it (the machine adapter's closeLeftOpen →
//   domains/local/local-push.js); the output gets `issues_closed` (and `issues_not_closed`), a log line each.
'use strict';

const path = require('path');
const { render } = require('./templates');
const {
  mergeClosingIssues,
  runOrigin,
} = require('./closing-issues');

const NO_REMOTE_SAID = 'Merged locally, this project has no remote.';

/** @param {any} step @param {any} ctx */
const keepsMergeLocal = (step, ctx) => step.push !== undefined && /^(no|false|off)$/i.test(render(String(step.push), ctx).trim());

/** #573: the repository has no origin (#73), read with the machine's git; a machine without git: false
 * @param {any} run @returns {Promise<boolean>} */
const lacksOrigin = async (run) => typeof run.machine?.git === 'function' && !(await runOrigin(run));

/**
 * The output of a push_main that does not push, or null: the person kept a change whose secrets were not checked on
 * this computer (run/secret-scan-step.js secretScanKeepsLocal, `secrets_not_checked`), or `push` says no (#573).
 * @param {any} run @param {any} step @param {string} base @param {(pushed: boolean, summary: string, extra?: object) => any} out
 */
function keptLocalOutput(run, step, base, out) {
  if (run.secretScanKeepsLocal?.()) return keptLocal(run, step, out(false, `Merged into the local ${base} on this computer, not pushed: its secrets were not checked, and the person chose to keep it here. Send it with Push in the Backlog when you want.`, { secrets_not_checked: true }));
  if (keepsMergeLocal(step, run.ctx)) return keptLocal(run, step, out(false, `Merged into the local ${base} on this computer, not pushed: the change was not sent to the remote (Push after the merge is off). Send it with Push in the Backlog when you want.`));
  return null;
}

/** @param {any} run @param {any} step @param {any} output */
async function keptLocal(run, step, output) {
  // #73: a project with no remote has nothing to send: said so, not "kept local" with a Push it cannot use
  if (await lacksOrigin(run)) output = { ...output, summary: NO_REMOTE_SAID, reason: NO_REMOTE_SAID, no_remote: true };
  run.ctx.local_push = { pushed: false, target: null, how: null, reason: output.reason };
  run.emitEvent('action.executed', { command: 'push: local base', skipped: true, output: output.summary });
  run.emitEvent('log', { level: 'info', kind: 'push_base', step_id: step.id, message: output.summary });
  return output;
}

/**
 * @param {any} r pushBase's result
 * @param {string} base
 * @param {string|null} rebasedOnto the commit an earlier rejected push put the local base back on
 * @param {(pushed: boolean, summary: string, extra?: object) => any} out the step's output maker
 */
function pushOutput(r, base, rebasedOnto, out) {
  const n = (r.commits || []).length;
  const where = r.target ? ` to ${r.target}` : '';
  const pushedSaid = `${r.how === 'fast-forward' ? 'Fast-forwarded' : 'Pushed'} ${n} commit${n === 1 ? '' : 's'} of ${base}${where}.`;
  const landed = rebasedOnto ? `${base} had moved: rebased onto ${rebasedOnto.slice(0, 8)} and pushed. ${pushedSaid}` : pushedSaid;
  const onRemote = !r.noRemote && !r.pushed && !r.reason && !n;
  const said = r.noRemote ? NO_REMOTE_SAID : r.pushed ? landed
    : r.reason || (n ? `Nothing pushed${where}.` : `Nothing to push: origin/${base} already has the local ${base}.`);
  const commands = r.commands || [];
  // the run's summary carries the commands once; the reason stays short (the chat shows each log line apart)
  const summary = commands.length ? `${said}\nTo bring the commits over:\n${commands.join('\n')}` : said;
  const reason = r.noRemote ? said : r.reason || said;
  return out(!!r.pushed, summary, { target: r.target || null, how: r.how || null, reason, commands, rejected: !!r.rejected, issues: r.issues || [], ...(r.noRemote ? { no_remote: true } : {}), ...(onRemote ? { on_remote: true } : {}), ...(r.pushed && rebasedOnto ? { rebased_onto: rebasedOnto } : {}) });
}

/** @param {any} run @param {{ repo: string, base: string }} wt @param {any} output */
async function pushRejected(run, wt, output) {
  const rw = await run.machine.rewindBase({ repo: wt.repo, base: wt.base, branch: run.ctx.local_merge.branch });
  if (rw.ok) {
    const summary = `origin/${wt.base} moved during the run: the push was rejected. The local ${wt.base} is back on origin/${wt.base} (${rw.onto.slice(0, 8)}): the run's branch is rebased onto it, merged and pushed again.`;
    return { ...output, summary, reason: summary, cause: 'moved', moved: true, onto: rw.onto };
  }
  const summary = `origin/${wt.base} moved during the run: the push was rejected, and the local ${wt.base} could not be put back on it: ${rw.reason} Push it from the Backlog (Update and push).`;
  return { ...output, summary, reason: summary, cause: 'moved', moved: false, failed: true };
}

/**
 * @param {any} run @param {any} step @param {{ repo: string, base: string }} wt @param {any} r pushBase's result
 * @param {any} output the step's output
 */
async function closeLeftOpenIssues(run, step, wt, r, output) {
  if (!r?.pushed || !run.machine.closeLeftOpen || !run.runDir) return output;
  const issues = await mergeClosingIssues(run);
  if (!issues.length) return output;
  const asked = { repo: wt.repo, base: wt.base, issues, commits: r.commits || [], platform: run.inputs?.git_platform || null, dir: path.join(run.runDir, 'issues') };
  /** @type {{ closed: { number: number, commit: string }[], failed: { number: number, error: string }[] }} */
  const c = await run.machine.closeLeftOpen(asked).catch((/** @type {any} */ e) => ({ closed: [], failed: issues.map((number) => ({ number, error: String(e?.message || e).split('\n')[0] })) }));
  const log = (/** @type {string} */ level, /** @type {string} */ message) => run.emitEvent('log', { level, kind: 'push_base', step_id: step.id, message });
  for (const x of c.closed || []) log('info', `#${x.number} was still open after the push: closed, with a comment naming ${String(x.commit).slice(0, 8)}.`);
  for (const x of c.failed || []) log('warn', `#${x.number} should have closed with the push and could not be closed: ${x.error}. Close it by hand.`);
  return { ...output, issues_closed: (c.closed || []).map((x) => x.number), ...(c.failed?.length ? { issues_not_closed: c.failed } : {}) };
}

module.exports = {
  closeLeftOpenIssues,
  keepsMergeLocal,
  keptLocal,
  keptLocalOutput,
  pushOutput,
  pushRejected,
};
