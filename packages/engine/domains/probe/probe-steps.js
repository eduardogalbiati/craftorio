// @ts-check
// #598 The probe's machine steps (workflows/probe.yaml; any workflow may use them), mixed into the run through
// its step registry (domains/run/run-steps.js, #177), as refactor_proposals' are:
// - throwaway_copy: a copy of the input repo_path under <workspace>/probe-copies/<run id>
//   (engine/run/throwaway-copy.js, through the run's makeRunThrowawayCopy: this module requires nothing of the
//   run, scripts/module-cycle-edges.json); the run's later checks and suites work in it (ctx.worktree_dir). Its output
//   says where the tests point (test-target-guard.js: the guard gate reads test_targets.safe) and the limits
//   said before (the project's last probe's time and cost, report.js estimateLimits);
// (break_on_purpose, the third step the probe adds, has no domain need: its method is the run's own,
// engine/run/break-on-purpose.js.)
// - probe_report: the report as data (report.js) from the run's steps: the copy, each check, suite (those before
//   the break) and agent step whose output has a status, with its tries (one per visit: the command and how it
//   ended, so the command that worked is the one recorded) and its time (the run's progress); a step that did not
//   run is skipped (the copy failed, the guard stopped it) or not asked for; the tests that failed before the
//   break; whether a suite after the break noticed it (a failure that was not there before). Compared with the last probe, kept for the project (report-store.js) and
//   the copy thrown away. A run that ends before it (stopped, the app closed) loses its copy at the run's end
//   (engine/run/checkout.js finishWorktree) or at the service's next cleanup pass.
// The project: the run's projectId, the input project_id, else the repository folder's name.

'use strict';

const fs = require('fs');
const path = require('path');
const {
  breakNoticed,
  buildReport,
  compareReports,
  estimateLimits,
} = require('./report');
const { lastReport, saveReport } = require('./report-store');
const { checkTestTargets } = require('./test-target-guard');

// the copy's own environment files the tests read, and the variables of the app's environment the guard looks at
const ENV_FILES = ['.env', '.env.test', '.env.testing'];
const GUARDED_ENV = /^(APP_ENV|ENV|NODE_ENV|RAILS_ENV)$|^(DATABASE|MONGO|REDIS|PG|MYSQL|POSTGRES)/i;
const REPORTED_TYPES = ['check', 'suite', 'throwaway_copy'];

/** KEY=VALUE lines of the copy's environment files (later files win) */
function copyEnv(dir) {
  const env = {};
  for (const name of ENV_FILES) {
    let text;
    try { text = fs.readFileSync(path.join(dir, name), 'utf8'); } catch { continue; }
    for (const line of text.split(/\r?\n/)) {
      const m = /^\s*(?:export\s+)?([A-Za-z_][\w]*)\s*=\s*(.*)$/.exec(line);
      if (m) env[m[1]] = m[2].trim().replace(/^(['"])(.*)\1$/, '$2');
    }
  }
  return env;
}

const minutes = (ms) => `${Math.max(1, Math.round(ms / 60e3))} min`;

const methods = {
  // where the probe works: { repo, wsRoot, projectId }
  // (the run's place, engine/workflow.js runPlace; with no project, the folder's name)
  probePlace() {
    const { folder, wsRoot, projectId } = this.runPlace();
    const repo = folder || '';
    return { repo, wsRoot, projectId: projectId || (repo ? path.basename(path.resolve(repo)) : 'project') };
  },

  async runThrowawayCopyStep(step) {
    const { repo, wsRoot, projectId } = this.probePlace();
    const log = (level, message) => this.emitEvent('log', { level, kind: 'throwaway_copy', step_id: step.id, message: `${step.id}: ${message}` });
    const limits = estimateLimits(lastReport(wsRoot, projectId));
    log('info', limits.known ? `the last probe of ${projectId} took ${minutes(limits.duration_ms)} and cost $${(limits.cost_usd || 0).toFixed(2)}; a long suite is told, never cut by a clock.` : `the first probe of ${projectId}: its time and cost are not known yet.`);
    const root = path.join(wsRoot, 'probe-copies');
    let dir;
    try {
      if (this.machine?.simulated && !fs.existsSync(path.join(repo, '.git'))) {
        dir = path.join(root, this.runId || 'simulated');
        fs.mkdirSync(dir, { recursive: true });
      } else {
        dir = await this.makeRunThrowawayCopy(repo, root);
      }
    } catch (e) {
      log('warn', `no copy of ${repo || 'the repository (no repo_path)'}: ${e.message}`);
      return { status: 'fail', message: e.message, limits, test_targets: { safe: true, reasons: [] } };
    }
    this.throwawayCopy = dir;
    this.ctx.worktree_dir = dir;
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => GUARDED_ENV.test(k)));
    const test_targets = checkTestTargets({ env: { ...env, ...copyEnv(dir) } });
    log(test_targets.safe ? 'info' : 'warn', `copy of ${repo} in ${dir}${test_targets.safe ? '' : `; the tests point to: ${test_targets.reasons.join(' ')}`}`);
    return { status: 'pass', dir, limits, test_targets };
  },

  // the steps the report shows, in the workflow's order, and the suites that ran after the break
  probeSteps() {
    const brk = this.wf.steps.findIndex((s) => s.type === 'break_on_purpose');
    const after = (i) => brk >= 0 && i > brk;
    const shown = this.wf.steps.filter((s, i) => (REPORTED_TYPES.includes(s.type) && !(s.type === 'suite' && after(i)))
      || ((!s.type || s.type === 'agent') && s.output_schema?.properties?.status));
    const afterBreak = this.wf.steps.filter((s, i) => s.type === 'suite' && after(i));
    return { shown, afterBreak, brk: brk >= 0 ? this.wf.steps[brk] : null };
  },

  async runProbeReportStep(step) {
    const { wsRoot, projectId } = this.probePlace();
    const { shown, afterBreak, brk } = this.probeSteps();
    const stateOf = (id) => this.ctx.steps[id] || { outputs: [], visits: 0 };
    const stopped = String(this.ctx.vars?.probe_stopped || '') === 'yes';
    // a step that did not run: skipped when the copy failed or the guard stopped the probe, else not asked for
    // (no install or build command, open_pr off)
    const copyFailed = this.wf.steps.some((s) => s.type === 'throwaway_copy' && stateOf(s.id).output?.status === 'fail');
    // each visit's time, from the run's progress (shared/run-progress-model.js: step.finished's duration)
    const durationOf = (id) => (this.ctx.trail || []).filter((t) => t.step === id).reduce((a, t) => a + (Number(t.durationMs) || 0), 0);
    const steps = shown.map((s) => {
      const st = stateOf(s.id);
      const outputs = (st.outputs?.length ? st.outputs : st.output ? [st.output] : []).filter(Boolean);
      const last = outputs.at(-1);
      const status = !st.visits || !last ? (copyFailed || stopped ? 'skipped' : 'not_asked')
        : last.status === 'pass' ? 'pass' : ['not_run', 'skipped', 'none'].includes(last.status) ? 'none' : 'fail';
      const tries = outputs.map((o) => ({ command: o.command || '', status: o.status === 'pass' ? 'pass' : 'fail' }));
      return { id: s.id, status, duration_ms: durationOf(s.id), tries, ...(last?.message && status === 'fail' ? { message: String(last.message) } : {}) };
    });
    const firstSuite = shown.find((s) => s.type === 'suite');
    const failed = (out) => (out?.failures || []).map((f) => f.test).filter(Boolean);
    const firstOut = stateOf(firstSuite?.id).output;
    const broken_before = failed(firstOut);
    const brokeOut = brk ? stateOf(brk.id).output : null;
    const checked = afterBreak.map((s) => stateOf(s.id).output).filter(Boolean).at(-1);
    // noticed: a failure after the break that was not there before (or a red suite after a green one)
    const noticed = breakNoticed(firstOut && { status: firstOut.status, failed: broken_before }, checked && { status: checked.status, failed: failed(checked) });
    const broken = brokeOut?.status === 'pass' && checked ? { file: brokeOut.file, description: brokeOut.description, noticed } : null;
    const previous = lastReport(wsRoot, projectId);
    const report = {
      ...buildReport({ steps, broken_before, break: broken, stopped }),
      run_id: this.runId || null,
      project_id: projectId,
      started_at: new Date(this.startedAt || Date.now()).toISOString(),
      finished_at: new Date().toISOString(),
      duration_ms: Date.now() - (this.startedAt || Date.now()),
      cost_usd: typeof this.runCostUsd === 'function' ? this.runCostUsd() : 0,
      ...(this.machine?.simulated ? { simulated: true } : {}),
    };
    const comparison = compareReports(previous, report);
    const file = saveReport(wsRoot, projectId, { ...report, comparison });
    // a probe branch the pull request step left on the remote goes before the copy that knows it
    await this.dropRunProbeBranches();
    const removed = this.removeRunThrowawayCopy();
    const asked = report.steps.filter((s) => s.asked !== false);
    const worked = asked.filter((s) => s.worked).length;
    const message = `${worked} of ${asked.length} step(s) worked; ${report.broken_before.length} test(s) already broken; ${report.unnoticed.length ? `the break in ${report.unnoticed[0].file} went unnoticed` : broken ? 'the break was noticed' : 'nothing broken on purpose was checked'}${comparison.first ? '' : `; since the last probe: ${comparison.newly_failing.length} newly failing, ${comparison.fixed.length} fixed`}.`;
    this.emitEvent('log', { level: 'info', kind: 'probe_report', step_id: step.id, message: `${step.id}: ${message} Saved in ${file}${removed ? '; the copy was thrown away' : '; the copy stays until the next cleanup'}.` });
    // the run's result carries the comparison too, as the saved file does
    return { status: 'pass', report: { ...report, comparison }, comparison, file, message };
  },
};

module.exports = {
  methods,
};
