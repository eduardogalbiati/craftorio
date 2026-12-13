// @ts-check
// Builds the Oracle's bounded, deterministic briefing from a run's saved evidence (#714).
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const { adviceLevel } = require('@craftorio/shared/oracle-advice-contract');
const { issueKey } = require('@craftorio/shared/roadmap-model');
const { effectiveWorktreeBase } = require('../../engine/base-ref');
const {
  prefixed,
  splitTestCommands,
} = require('../../engine/suite-command-parts');
const { failuresIn } = require('../../engine/suite-failures');
const { resolveWorktreeBaseRef } = require('../../engine/worktree');
const { parentTasks } = require('../po/po-split');
const {
  carriedSteps,
  readEvents,
  timelineLine,
} = require('../supervisor/supervisor');
const {
  git,
  insidePath,
} = require('./oracle-read');

/** @param {string} runDir */
function runWorktree(runDir, events = readEvents(runDir)) {
  const event = events.findLast((e) => ['worktree.ready', 'worktree.removed'].includes(e.type));
  if (event?.type !== 'worktree.ready') return null;
  return event;
}

/** @param {string} runDir */
async function runBase(runDir, events = readEvents(runDir)) {
  const wt = runWorktree(runDir, events);
  if (!wt?.repo) return null;
  const first = events.find((e) => e.type === 'worktree.ready' && e.repo === wt.repo && e.base === wt.base);
  const legacyRef = !first.reused && (!first.recreated || first.ref === first.base ||
    first.ref === `origin/${first.base}` || first.ref === `upstream/${first.base}`) ? first.ref : null;
  const inputs = events.find((e) => e.type === 'workflow.started')?.inputs;
  const saved = effectiveWorktreeBase(events, first);
  const ref = saved.ref || (legacyRef === 'HEAD' ? null : legacyRef) || await resolveWorktreeBaseRef(wt.repo, wt.base, {
    remote: wt.remote ?? (inputs?.mode !== 'local'),
    fork: wt.fork,
    parentBranch: wt.parent_branch || inputs?.parent_branch,
  });
  if (!ref) return null;
  const tip = await git(wt.repo, 'rev-parse', ['--verify', '--end-of-options', `${ref}^{commit}`]).then((s) => s.trim()).catch(() => saved.commit);
  if (!tip) return null;
  return { ref, tip, initial: first.base_commit || (legacyRef ? first.commit : null) };
}

/** @param {any[]} events @param {string} approvalId */
function openGateIndex(events, approvalId) {
  const at = events.findLastIndex((e) => e.type === 'approval.requested' && e.approval_id === approvalId);
  if (at < 0 || events.slice(at + 1).some((e) => e.type === 'workflow.finished' ||
    (e.type === 'approval.resolved' && e.approval_id === approvalId) ||
    (e.type === 'run.recovered' && e.kept_gate !== approvalId))) return -1;
  return at;
}

/** @param {any} output */
const isSuite = (output) => output?.log &&
  (output.kind === 'suite' || /^logs[\\/]suite[-.]/.test(output.log));

/** @param {string} runDir @param {any[]} events */
function latestSuite(runDir, events = readEvents(runDir)) {
  const current = events.findLast((e) => e.type === 'step.finished' && isSuite(e.output));
  if (current) {
    const wt = runWorktree(runDir, events);
    return { output: current.output, dir: runDir, cwd: wt?.work_dir || wt?.dir };
  }
  const started = events.find((e) => e.type === 'workflow.started') || {};
  const inherited = Object.entries(carriedSteps(runDir, started)).filter(([, step]) => isSuite(step.output));
  let source = started.resumed_from?.run_id;
  for (let depth = 0; source && depth <= 20; depth++) {
    const dir = path.join(path.dirname(runDir), path.basename(String(source)));
    if (dir === runDir) break;
    const prior = readEvents(dir);
    const found = prior.findLast((e) => e.type === 'step.finished' && inherited.some(([id, value]) =>
      id === e.step_id && isDeepStrictEqual(value.output, e.output)));
    if (found) {
      const checkout = prior.findLast((e) => e.type === 'worktree.ready');
      return { output: found.output, dir, cwd: checkout?.work_dir || checkout?.dir };
    }
    source = prior.find((e) => e.type === 'workflow.started')?.resumed_from?.run_id;
  }
  const output = inherited.at(-1)?.[1].output;
  return { output, dir: output ? null : runDir, cwd: runWorktree(runDir, events)?.dir };
}

/** @param {any} output */
function suiteEntries(output) {
  const command = output?.step_command || output?.command;
  const split = splitTestCommands(command);
  if (Array.isArray(output?.commands) && output.commands.length) return output.commands.filter((entry) => typeof entry?.folder === 'string').map((entry) => {
    // Older entries lack step_command. The log ordinal refers to the original command
    // even when a files round skipped some entries or two commands used the same folder.
    const ordinal = /-(\d+)\.log$/.exec(entry.log || '')?.[1];
    const original = ordinal ? split?.[Number(ordinal) - 1] : null;
    return { ...entry, command: entry.step_command || (original && original.folder === entry.folder ? original.command : entry.command) };
  });
  if (split?.length === 1) return [{ ...output, ...split[0] }];
  return [{ ...output, folder: '.', command }];
}

/** @param {string} runDir @param {any} entry */
function readSuiteLog(runDir, entry, diagnostics) {
  try {
    const logsDir = path.join(runDir, 'logs');
    const newest = () => fs.readdirSync(logsDir).filter((name) => /^suite-\d+\.log$/.test(name))
      .sort((a, b) => Number(b.slice(6, -4)) - Number(a.slice(6, -4)))[0];
    if (diagnostics && entry.human_log) {
      const human = insidePath(runDir, entry.human_log);
      if (fs.existsSync(human)) return fs.readFileSync(human, 'utf8');
    }
    const relative = entry.log || path.join('logs', newest() || '');
    const file = insidePath(runDir, relative);
    return fs.readFileSync(file, 'utf8');
  } catch { return ''; }
}

/** @param {string} runDir */
function latestSuiteFailures(runDir, events = readEvents(runDir), diagnostics = false) {
  const suite = latestSuite(runDir, events);
  const failures = suiteEntries(suite.output).flatMap((entry) => {
    if (!suite.dir || (suite.output?.commands?.length && !entry.log)) return [];
    const cwd = suite.cwd && path.join(suite.cwd, entry.folder);
    return failuresIn(readSuiteLog(suite.dir, entry, diagnostics), cwd, entry.command, diagnostics)
      .map((failure) => ({ ...failure, file: prefixed(entry.folder, failure.file), suiteLog: entry.log }));
  });
  return failures.length || !Array.isArray(suite.output?.failures) ? failures
    : suite.output.failures.filter((failure) => typeof failure?.test === 'string' && typeof failure?.error === 'string');
}

/** @param {unknown} value @param {number} max */
function clipBytes(value, max) {
  const bytes = Buffer.from(String(value ?? ''));
  if (bytes.length <= max) return bytes.toString();
  return bytes.subarray(0, max - 6).toString().replace(/\uFFFD$/, '') + '\n…';
}

/** @param {any} gate */
function gateLines(gate) {
  const shape = gate.shape || gate.gate || {};
  const recommendation = shape.recommend || gate.brief?.recommendation;
  const choice = (c) => typeof c === 'string' ? c : `${c?.id ?? c?.key ?? ''} ${c?.label || ''}`.trim();
  return [
    gate.step_id,
    clipBytes(shape.what || gate.brief?.headline || gate.message, 450),
    ...(gate.choices || []).map(choice),
    ...(shape.options || []).filter(Boolean).map((o) => `${choice(o)}: ${o.consequence || o.description || ''}`),
    !gate.choices && !shape.options?.length && `Approve: ${gate.approve?.label || 'Approve'} / Reject: ${gate.reject?.label || 'Reject'}`,
    recommendation && `Recommendation ${recommendation.option ?? recommendation.id ?? recommendation.answer ?? ''}: ${recommendation.reason || recommendation.why || ''}`,
    shape.no_recommendation,
    shape.before || gate.brief?.user_action,
    ...(shape.details || []),
  ];
}

// #729: the gate's real options for the Oracle's advice ([{ id, label, consequence, landsRed }]), the same
// sources gateLines reads (shape.options, else choices, else approve/reject). landsRed marks the choice the
// gate's step declares with `lands_red:` (the event's `lands_red`, whatever language its texts are in); a
// record from before it falls back to its English consequence ("not tested green").
const RED_LANDING = /not tested green|red suite|failing tests?|tests? (?:still )?fail/i;
/** @param {any} gate */
function gateOptions(gate) {
  const shape = gate.shape || gate.gate || {};
  const list = shape.options?.length ? shape.options
    : gate.choices?.length ? gate.choices.map((c) => typeof c === 'string' ? { id: c, label: c } : { ...c, id: c?.id ?? c?.key })
      : [{ id: 'approve', label: gate.approve?.label || 'Approve' }, { id: 'reject', label: gate.reject?.label || 'Reject' }];
  const declared = typeof gate.lands_red === 'string' ? gate.lands_red : null;
  return list.filter((o) => o && o.id != null && o.id !== '').map((o) => {
    const consequence = String(o.consequence || o.description || o.help || '');
    const landsRed = declared ? String(o.id) === declared : RED_LANDING.test(consequence);
    return { id: String(o.id), label: String(o.label || o.id), consequence, ...(landsRed ? { landsRed: true } : {}) };
  });
}

// #729: a gate's decision level (1-5, #730 sets it on the gate); until then a gate without one is level 2,
// so its advice keeps the cheaper gate model (oracle-advice.js adviceModel)
/** @param {any} gate */
const gateLevel = (gate) => adviceLevel(gate.level) ?? adviceLevel(gate.shape?.level) ?? 2;

/** @param {{runDir: string, approvalId: string, issues?: any[], restored?: boolean}} input */
async function gateEvidence({ runDir, approvalId, issues, restored }) {
  const events = readEvents(runDir);
  const at = openGateIndex(events, approvalId);
  if (at < 0) return { brief: '', failures: [] };
  if (restored && events.some((e) => e.type === 'oracle.gate_analysis' && e.approvalId === approvalId)) return { brief: '', failures: [] };
  const gate = events[at];
  const earlier = events.slice(0, at);
  const started = earlier.find((e) => e.type === 'workflow.started') || {};
  const steps = new Map(Object.entries(carriedSteps(runDir, started))
    .map(([id, step]) => [id, { step_id: id, output: step.output }]));
  for (const event of earlier) {
    if (event.type !== 'step.finished') continue;
    steps.delete(event.step_id);
    steps.set(event.step_id, event);
  }
  const step = [...steps.values()].at(-1);
  const requirements = new Map([...steps.values()].flatMap((e) => Array.isArray(e.output?.requirements) ? e.output.requirements : [])
    .filter((r) => typeof r?.criterion === 'string' && r.criterion.trim()).map((r) => {
      const id = /^\[(?:L-)?\d+:\d+\](?=\s|$)/.exec(r.criterion)?.[0];
      return [id || r.criterion, r];
    }));
  const matched = new Set();
  const savedIssues = Array.isArray(started.issues) ? started.issues.filter(Boolean) : started.issue ? [started.issue] : [];
  const issueList = Array.isArray(issues) ? issues.filter(Boolean) : savedIssues;
  const tasks = issueList.flatMap((issue) => {
    const key = issueKey(issue);
    const saved = started.issue_tasks?.[key];
    const legacy = savedIssues.find((i) => issueKey(i) === key && typeof i.body === 'string');
    return (saved ?? parentTasks(legacy?.body ?? issue.body)).map(({ n, text: task }) => {
      const id = `[${key}:${n}]`;
      const numbered = requirements.get(id);
      // A position identifies a task only in the original checklist. If that was not saved,
      // require the criterion to name the task itself before linking fresh issue text.
      const r = (saved || legacy || numbered?.criterion.slice(id.length).trim() === task ? numbered : null) || requirements.get(task);
      if (r) matched.add(r);
      return r?.evidence && !r.left_out_reason
        ? `[x] ${task} ${id} — ${r.evidence}`
        : r?.left_out_reason ? `[ ] ${task} ${id} — pending: ${r.left_out_reason}`
          : `? ${task} ${id} — No linked evidence; status unverified`;
    });
  });
  const unmatched = [...requirements.values()].filter((r) => !matched.has(r))
    .map((r) => `${r.criterion} — ${r.left_out_reason || r.evidence || 'No evidence'}`);
  const requests = new Map(earlier.filter((e) => e.type === 'approval.requested').map((e) => [e.approval_id, e]));
  const answers = earlier.filter((e) => e.type === 'approval.resolved').map((e) =>
    `${requests.get(e.approval_id)?.message || e.step_id || e.approval_id} — ${timelineLine(e)?.trim()} ${e.feedback || ''}`.trim());
  const wt = runWorktree(runDir, earlier);
  const failures = latestSuiteFailures(runDir, earlier);
  const base = await runBase(runDir, earlier);
  const stat = wt && base ? await git(wt.dir, 'diff', ['--stat', `${base.tip}...HEAD`, '--']).catch(() => '') : '';
  const motion = base?.initial ? (base.tip === base.initial ? 'unchanged' : 'moved') : 'initial commit unavailable';
  /** @type {[string, number, unknown[]][]} */
  const sections = [
    ['Open gate', 1750, gateLines(gate)],
    ['Issue tasks', 1050, tasks],
    ['Unlinked step evidence', 550, unmatched],
    ['Earlier gate answers', 1300, answers],
    ['Last completed step', 900, [step?.step_id, step?.output?.status, step?.output?.message || step?.output?.summary ||
      (step ? JSON.stringify(step.output) : '')]],
    ['Latest suite failures', 1400, failures.map((f) => `${f.test} — ${f.file}: ${f.error.split('\n')[0]}`)],
    ['Branch diff and base', 1150, [base ? `Base ${motion} (${base.ref})` : 'Base status unavailable', stat]],
  ];
  return {
    failures, options: gateOptions(gate), level: gateLevel(gate), recommend: gate.shape?.recommend || null,
    brief: sections.map(([label, max, lines]) =>
      clipBytes(`## ${label}\n${lines.filter(Boolean).join('\n') || 'None recorded'}`, max)).join('\n\n'),
  };
}

/** @param {Parameters<typeof gateEvidence>[0]} input */
async function buildGateBrief(input) {
  return (await gateEvidence(input)).brief;
}

module.exports = {
  buildGateBrief,
  clipBytes,
  gateEvidence,
  gateLevel,
  gateOptions,
  latestSuite,
  latestSuiteFailures,
  openGateIndex,
  runBase,
  runWorktree,
  suiteEntries,
};
