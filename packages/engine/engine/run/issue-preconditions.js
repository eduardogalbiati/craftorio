// @ts-check
// #609 what an issue calls its design or its contract is a precondition, checked before any agent works (start of
// the run, workflow.js `start`; never for a recovered run, nor for a resumed one whose previous run got past it, which
// carries the choice instead: carryIssueContract). Methods (WorkflowRun, joined through run/steps.js):
// - checkIssueContract(): brings the documents repository's clone (input docs_repo) up to date and says how it went
//   (a `docs_refresh` log: updated, or from when its files are when it could not be); then looks for the files and
//   folders the task and its issues name as their design or contract (engine/issue-contract.js, no model). One
//   missing opens a gate (`issue_contract`): what is missing and where it was looked for (#704: each path where it
//   lives, code in the code checkout, documents in the documents repository; only a missing document suggests
//   "Try again", a missing code path suggests going on or fixing the issue's text); "Try again" fetches and
//   looks again, "Go on without it" goes on and records it (the `contract_missing` log, ctx.contract_missing for
//   the templates, summary.contract_missing, result.md), "Stop the run" ends it cancelled. Returns 'stop' when the run ends there, else null.
// The documents clone is fetched in a simulated run too: it is the project's documents, not the run's work, and a
// fast-forward never touches the person's changes there (refreshClone). Not for a run that writes the documents
// repository itself (writesDocsRepo, #652: write-doc), whose acts bring the remote in when they publish.

'use strict';

const path = require('path');
const I18n = require('@craftorio/shared/i18n');
const { missingNamed, refreshClone } = require('../issue-contract');
const { worktreeTarget } = require('./checkout');

const CHOICES = ['retry', 'continue', 'stop'];

const methods = {
  // the text that names the run's design or contract: its task and its issues' bodies
  issueContractText() {
    const bodies = (this.issues || []).map((i) => (i && typeof i === 'object' ? String(i.body || '') : ''));
    return [String(this.inputs?.task || ''), ...bodies].filter(Boolean).join('\n\n');
  },

  // the documents clone brought up to date, said in the run's log
  async refreshDocsClone(docsRepo) {
    const r = await refreshClone(docsRepo, String(this.inputs?.docs_branch || ''));
    if (r.status === 'none') return r;
    const message = r.status === 'updated'
      ? `Documents: ${docsRepo} brought up to date (${String(r.from).slice(0, 7)} → ${String(r.to).slice(0, 7)}).`
      : r.status === 'current'
        ? `Documents: ${docsRepo} is up to date.`
        : `Documents: ${docsRepo} could not be brought up to date (${r.reason}); its files are as of ${r.as_of || 'an unknown date'}.`;
    this.emitEvent('log', { level: r.status === 'stale' ? 'warn' : 'info', kind: 'docs_refresh', status: r.status, ...(r.as_of ? { as_of: r.as_of } : {}), message });
    return r;
  },

  // A resumed run whose previous run got past the check keeps what it chose (resume.issueContract) and never asks
  // again: its agents have worked; one that stopped at the gate is checked again.
  carryIssueContract() {
    const prev = this.resume?.issueContract;
    if (!prev?.passed) return false;
    if (Array.isArray(prev.missing) && prev.missing.length) {
      this.ctx.contract_missing = prev.missing;
      const list = prev.missing.map((m) => `${m.path} (looked for in ${m.looked_in})`).join('; ');
      this.emitEvent('log', { level: 'warn', kind: 'contract_missing', missing: prev.missing, message: `Goes on without what the issue names, as the person chose in the run it resumes: ${list}.` });
    }
    return true;
  },

  // #652 the run writes the documents repository itself (write-doc: its worktree is on docs_repo, a simulated run writes
  // the clone): the clone is never moved under it. What a teammate published meanwhile comes in with the act's publish
  // (channels/docs.js), a conflict when both changed the same section, never as a fast-forward that drops an answer.
  writesDocsRepo(docsRepo) {
    const cfg = this.wf?.orchestrator?.worktree;
    if (!cfg) return false;
    const { repo } = worktreeTarget(cfg, this.ctx);
    return !!repo && path.resolve(repo) === path.resolve(docsRepo);
  },

  async checkIssueContract() {
    if (this.recovered || this.carryIssueContract()) return null;
    const docsRepo = String(this.inputs?.docs_repo || '').trim();
    const refresh = !!docsRepo && !this.writesDocsRepo(docsRepo);
    if (refresh) await this.refreshDocsClone(docsRepo);
    const text = this.issueContractText();
    const repo = this.ctx.worktree_dir || this.inputs?.repo_path || '';
    const docsFolder = String(this.inputs?.docs_folder || '');
    for (;;) {
      const missing = missingNamed({ text, docsRepo, repo, docsFolder });
      if (!missing.length) return null;
      const answer = await this.askMissingContract(missing);
      if (answer === 'retry') {
        if (refresh) await this.refreshDocsClone(docsRepo);
        continue;
      }
      const list = missing.map((m) => `${m.path} (looked for in ${m.looked_in})`).join('; ');
      if (answer === 'continue') {
        this.ctx.contract_missing = missing;
        this.emitEvent('log', { level: 'warn', kind: 'contract_missing', missing, message: `Went on without what the issue names, as the person chose: ${list}.` });
        return null;
      }
      this.endStatus = { status: 'cancelled', message: `Stopped before any agent worked: the issue names what is not there: ${list}.` };
      return 'stop';
    }
  },

  // The gate: what is missing and where it was looked for, and the three answers. A yes (an auto-approve) goes on
  // without it, a no or a timeout stops the run. #704 "try again" is suggested only for a missing document (it can
  // be pushed to its repository); a missing code path suggests going on, or fixing the issue's text.
  async askMissingContract(missing) {
    const place = (m) => (m.where === 'docs' ? 'the documents repository' : m.kind === 'code' ? 'the project\'s code' : 'the repository');
    const lines = missing.map((m) => `- \`${m.path}\`: not in ${place(m)} (${m.looked_in})`);
    const onlyCode = missing.every((m) => m.kind === 'code');
    const choices = CHOICES.map((id) => ({ id, label: I18n.t(`engine.issue_contract_${id}`), help: I18n.t(`engine.issue_contract_${id}_help`) }));
    const { answer } = await this.requestApproval({
      id: 'issue_contract', raw: true,
      message: [
        `The issue names ${missing.length === 1 ? 'a file or folder' : `${missing.length} files or folders`} as its design or contract, and ${missing.length === 1 ? 'it is' : 'they are'} not there:`,
        lines.join('\n'),
        onlyCode
          ? 'It is code the project does not have: go on without it, which the run\'s report records, or fix the issue\'s text and try again.'
          : 'Add it (push it to its repository), then try again; or go on without it, which the run\'s report records.',
      ].join('\n\n'),
      choices,
      shape: {
        what: I18n.t('engine.issue_contract_what', { count: missing.length, path: missing[0].path }),
        recommend: onlyCode
          ? { option: 'continue', reason: I18n.t('engine.issue_contract_recommend_code') }
          : { option: 'retry', reason: I18n.t('engine.issue_contract_recommend') },
        options: choices.map((c) => ({ id: c.id, consequence: c.help })),
        details: lines,
      },
    });
    if (typeof answer === 'boolean') return answer ? 'continue' : 'stop';
    return CHOICES.includes(answer) ? answer : 'stop';
  },
};

module.exports = {
  methods,
};
