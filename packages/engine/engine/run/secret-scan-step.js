// @ts-check
// `type: secret_scan` (#49): the secret scan of a run's own commits, a step without an agent as those of
// machine-steps.js (`runSecretScanStep`; `secretScan` what it answers, `secretScanRefs` the refs whose
// commits are not the run's). packages/engine/engine/secret-scan.js runs gitleaks and reads its report.
// #110: a scan that did not run names its catalog key (message_key, message_params) next to its English message.
// The output says which of the three it is (`result`: clean, found, not_checked; `not_checked`: why). A scan that
// did not happen because gitleaks is not installed, in a run that sends the change outside the computer (`sends`,
// fragments/secret-scan-pipeline.yaml), asks the person first at an engine gate (`askUncheckedSecrets`): check
// again, send anyway, or keep it on this computer (`decision`). Keep it: a Local run merges and does not push
// (`secretScanKeepsLocal`, read by push_base); any other run ends before anything leaves (`ends_run`). A
// simulated run never asks. A scan not checked says so again at the end of the run (`sayUncheckedSecrets`).

'use strict';

const fs = require('fs');
const I18n = require('@craftorio/shared/i18n');
const { installHint, installHintKey } = require('../../domains/machine/install-commands');
const { childEnv } = require('../child-env');
const { withCliPath } = require('../providers');
const secretScan = require('../secret-scan');
const { git } = require('../worktree');
const { render } = require('./templates');

const UNCHECKED_CHOICES = ['recheck', 'send', 'keep_local'];
// why a scan was not checked that the end of the run says again: the person turned it off, or there was nothing to scan
const QUIET_REASONS = ['off', 'no_commits'];

const methods = {
  // `type: secret_scan` (#49): gitleaks on the run's own commits (packages/engine/engine/secret-scan.js), real in
  // a simulation too. `enabled`: a template, the input that turns it off ('off'); `since`: a template, the tag a
  // release scans from (empty: the whole history); `sends`: a template, whether the run sends the change outside
  // the computer (no: it stays local; absent: yes). Output: { kind: 'secret_scan', status: pass | fail | skipped | error,
  // result: clean | found | not_checked, not_checked (off, not_installed, no_checkout, no_commits, unreadable, failed,
  // timed_out), findings: [{ rule, file, line, commit }], ignored, config, message, round, sends, decision }: skipped
  // (off, no gitleaks, no checkout, no commit of the run's own, #116) and error (gitleaks failed or timed out) both
  // say "Secrets not scanned"; a simulation without the base's commits is skipped, a real run is an error.
  async runSecretScanStep(step, st) {
    let scanned = await this.secretScan(step);
    const sends = this.secretScanSends(step);
    // an answer already given in this run (a later round of the scan) stands: the person is asked once
    let decision = this.ctx.steps?.[step.id]?.output?.decision || null;
    while (!decision && sends && !this.machine.simulated && secretScan.resultOf(scanned).not_checked === 'not_installed') {
      const answer = await this.askUncheckedSecrets(step, scanned);
      if (answer !== 'recheck') { decision = answer; break; }
      scanned = await this.secretScan(step);
    }
    let output = {
      kind: 'secret_scan', round: st.visits, findings: [], ignored: [], config: [], ...scanned, ...secretScan.resultOf(scanned),
      sends, ...(decision && secretScan.resultOf(scanned).result === 'not_checked' ? { decision } : {}),
    };
    this.emitEvent('log', { level: output.status === 'pass' ? 'info' : 'warn', kind: 'secret_scan', step_id: step.id, status: output.status, result: output.result, message: `${step.id}: ${output.message.split('\n')[0]}` });
    if (output.decision === 'keep_local') output = this.keepUncheckedLocal(step, output);
    else if (output.decision === 'send') this.emitEvent('log', { level: 'warn', kind: 'secret_scan', step_id: step.id, message: `${step.id}: sent without the secret scan, as the person chose.` });
    return output;
  },

  async secretScan(step) {
    const given = (key) => render(String(step[key]), this.ctx).trim();
    // #110: message stays English (prompts, the result summary); message_key/message_params give the screens' text
    const said = (key, params = {}) => ({ message_key: `engine.${key}`, message_params: params });
    const skipped = (why, key, reason, params) => ({ status: 'skipped', not_checked: reason, message: `${secretScan.NOT_SCANNED}: ${why}.`, ...said(key, params) });
    const worktree = this.ctx.worktree_dir;
    if (step.enabled != null && /^(off|false|no)$/i.test(given('enabled'))) return skipped('turned off for this run', 'secret_scan_off', 'off');
    if (!worktree || !fs.existsSync(worktree)) return skipped('the run has no checkout', 'secret_scan_no_checkout', 'no_checkout');
    const file = await secretScan.findGitleaks();
    if (!file) return { status: 'skipped', not_checked: 'not_installed', message: secretScan.notInstalledMessage(), ...secretScan.notInstalledKey() };
    let dir;
    let range;
    try {
      // gitleaks reads its ignore file and its configuration from the repository's top folder
      dir = await git(['rev-parse', '--show-toplevel'], worktree);
      range = await secretScan.commitRange(dir, step.since != null ? { since: given('since') } : { refs: this.secretScanRefs() });
      // #116: zero commits is not a pass (a developer that committed nothing looked clean)
      if (!(await secretScan.commitCount(dir, range))) return skipped('the run has no commit of its own, nothing to scan', 'secret_scan_no_commits', 'no_commits');
    } catch (e) {
      const error = String(e.message).split('\n')[0];
      const why = `the run's commits could not be read (${error})`;
      return this.machine.simulated ? skipped(why, 'secret_scan_commits', 'unreadable', { error })
        : { status: 'error', not_checked: 'unreadable', message: `${secretScan.NOT_SCANNED}: ${why}.`, ...said('secret_scan_commits', { error }) };
    }
    const env = withCliPath(childEnv(process.env, { passthrough: this.envPassthrough() }));
    const scanned = await secretScan.scanSecrets({ dir, file, range, env, signal: this.abort.signal });
    return { ...scanned, ...(await secretScan.newEntries(dir, range)) };
  },

  // baseRefs (run/checkout.js), as the test guard reads them. A Remote run leaves the local base out (it may hold
  // commits that were never pushed) and adds the parent's branch of a stacked run (#807).
  secretScanRefs() {
    const refs = this.baseRefs();
    if (!this.worktree?.remote) return refs;
    const parent = String(this.ctx.inputs?.parent_branch ?? '').trim();
    return [...refs.filter((ref) => !ref.startsWith('refs/heads/')), ...(parent ? [`refs/remotes/origin/${parent}`] : [])];
  },

  // `sends` (a template): no keeps the change on this computer; a step without it sends (a push, a pull request)
  secretScanSends(step) {
    if (step.sends == null) return true;
    return !/^(no|false|off)$/i.test(render(String(step.sends), this.ctx).trim());
  },

  // A Local run lands with a local merge and a push_main the person can skip; any other run sends as it lands
  secretScanLandsLocally() {
    return this.ctx.inputs?.mode === 'local' && (this.wf?.steps || []).some((s) => s?.type === 'push_base');
  },

  // The person kept the change on this computer: a Local run merges and push_base does not push; any other run
  // ends here, its branch keeping the work, nothing sent
  keepUncheckedLocal(step, output) {
    if (this.secretScanLandsLocally()) {
      this.emitEvent('log', { level: 'info', kind: 'secret_scan', step_id: step.id, message: `${step.id}: the change stays on this computer, as the person chose: it is merged locally and not pushed.` });
      return output;
    }
    const message = 'Kept on this computer, as the person chose: the secret scan did not run, so nothing was sent. The run\'s branch keeps the work; install gitleaks and run it again to send it.';
    return { ...output, ends_run: { status: 'cancelled', message } };
  },

  // The gate before anything leaves: what was not checked, how to install gitleaks, and the three answers. A
  // question, not a lock: whatever the person picks is taken. An answer that is not one of the choices (a timeout
  // answers the last one, an auto-approve says yes) keeps the change on this computer.
  async askUncheckedSecrets(step, scanned) {
    const hint = installHint('gitleaks');
    const hintKey = installHintKey('gitleaks');
    const install = hint ? (hintKey ? I18n.translated(hintKey, hint) : hint) : I18n.t('engine.secret_scan_unchecked_no_hint');
    const local = this.secretScanLandsLocally();
    const keepHelp = I18n.t(local ? 'engine.secret_scan_unchecked_keep_local_help' : 'engine.secret_scan_unchecked_keep_stop_help');
    const choices = [
      { id: 'recheck', label: I18n.t('engine.secret_scan_unchecked_recheck'), help: I18n.t('engine.secret_scan_unchecked_recheck_help', { hint: install }) },
      { id: 'send', label: I18n.t('engine.secret_scan_unchecked_send'), help: I18n.t('engine.secret_scan_unchecked_send_help') },
      { id: 'keep_local', label: I18n.t('engine.secret_scan_unchecked_keep_local'), help: keepHelp },
    ];
    const { answer } = await this.requestApproval({
      id: `${step.id}:not_checked`, raw: true,
      message: [
        `${scanned.message} The run is about to send the change outside this computer (${local ? 'a push' : 'a push and a pull request, or a release'}), and no one checked it for secrets (passwords, keys, tokens).`,
        `Install gitleaks: ${hint || 'see https://github.com/gitleaks/gitleaks'}.`,
        'Check again once it is installed, send anyway, or keep it on this computer.',
      ].join('\n\n'),
      choices,
      // #438: the gate's fixed shape (run/gate-shape.js)
      shape: {
        what: I18n.t('engine.secret_scan_unchecked_what'),
        recommend: { option: 'recheck', reason: I18n.t('engine.secret_scan_unchecked_recommend') },
        options: choices.map((c) => ({ id: c.id, consequence: c.help })),
        details: [I18n.t('engine.secret_scan_unchecked_install', { hint: install })],
      },
    });
    return UNCHECKED_CHOICES.includes(answer) ? answer : 'keep_local';
  },

  // A machine step's output `ends_run: { status, message }` (this step's "keep it on my computer"; workflow.js
  // runStep calls it for any plain machine step): the run ends there, its transitions not taken
  endFromStep(step, st, output, t0) {
    const { status, message } = output.ends_run;
    this.emitEvent('step.finished', { step_id: step.id, visit: st.visits, iteration: st.iteration, output, duration_ms: Date.now() - t0 });
    st.outputs?.push(output);
    if (status && status !== 'success') this.endStatus = { status, message };
    this.emitEvent('log', { level: 'warn', step_id: step.id, message });
    this.emitEvent('step.transition', { from: step.id, to: 'end', when: 'ends_run', ...(status ? { status } : {}) });
    return 'end';
  },

  // push_base: the person kept a change whose secrets were not checked on this computer
  secretScanKeepsLocal() {
    return Object.values(this.ctx.steps || {}).some((s) => s?.output?.kind === 'secret_scan' && s.output.decision === 'keep_local');
  },

  // The end of the run says again that a scan did not happen (never for one turned off or with nothing to scan)
  sayUncheckedSecrets() {
    for (const [id, s] of Object.entries(this.ctx.steps || {})) {
      const o = s?.output;
      if (o?.kind !== 'secret_scan' || o.result !== 'not_checked' || QUIET_REASONS.includes(o.not_checked)) continue;
      const sent = o.decision === 'send' ? ' The change was sent anyway, as the person chose.' : '';
      this.emitEvent('log', {
        // no step_id: a line of its own at the end of the chat, not a note under the step
        level: 'warn', kind: 'secret_scan_end', scan_step: id, result: 'not_checked', not_checked: o.not_checked,
        message: `Secrets not checked in this run (${String(o.message || '').split('\n')[0]}).${sent}`,
        message_key: o.decision === 'send' ? 'engine.secret_scan_unchecked_end_sent' : 'engine.secret_scan_unchecked_end',
        message_params: { reason: I18n.t(`engine.secret_scan_reason_${o.not_checked}`) },
      });
    }
  },
};

module.exports = {
  methods,
};
