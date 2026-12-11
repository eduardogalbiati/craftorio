// @ts-check
// The Security tab's findings of a project (#154): one store per project
// (<workspace>/security/<project id>/findings.json: { version, lastRun, tools, findings }) and the rules that
// keep it:
// - applyRun merges a tool's raw findings (security-parsers.js) into the store. The same vulnerability from two
//   tools is one finding: a dependency matches by package and a shared CVE / GHSA id (and the same installed
//   version when both name one), a secret by file, line and commit, a code finding by rule, file and line. Each
//   tool's report is kept apart (`reports`), so the merged fields follow what the tools say now; a finding no
//   tool reports any more is fixed (`fixedAt`), and comes back if one reports it again. #155: Trivy's dependency
//   findings meet npm audit's and OSV-Scanner's by the same rule; Semgrep's and the other phase-2 code findings
//   by rule, file and line.
// - applyReview (#203) adds the code review's non-blocking security notes as code findings "from the review".
// - acceptRisk / reopen: the owner's "risk accepted", with a reason and an end date; it ends by itself at
//   that date, or before when the finding's severity rises above the accepted one.
// - setFiled records the issue a finding was filed as; noteDone when that issue closed or its PR merged (the
//   owner's decision of 2026-11-29: fixed at the merge, without waiting for the next run).
// - view: the findings as the tab reads them, each with its state (new: first seen in the last run; known;
//   fixed; accepted), sorted by severity, and the counts. A finding that only temporarily disabled tools report
//   (security-tools.js PAUSED) is left out, and stays in the store for when the tool comes back.
// - isMalicious (#159): a dependency with a MAL- id; sameDependency: a package and a shared CVE / GHSA id.
// Fixed findings leave the store after KEEP_FIXED_DAYS. No process, no network: only the store's file.

'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
// #597: the finding's state lives in packages/shared, so the project panel's grades read the same rule
const { stateOf } = require('@craftorio/shared/security-finding-state');
const reviewGate = require('./review-gate');
const { compareVersions, isMajorUpgrade, SEVERITIES } = require('./security-parsers');
const { isPaused } = require('./security-tools');

const VERSION = 1;
const DAY = 864e5;
const KEEP_FIXED_DAYS = 90;
const RECENT_FIXED_DAYS = 30;
const MAX_REASON = 500;
// whose words lead when two tools name the same finding
const TOOL_ORDER = ['npm-audit', 'osv-scanner', 'trivy', 'gitleaks', 'semgrep', 'electronegativity', 'zizmor', 'actionlint', 'platform-alerts'];

const rank = (severity) => { const i = SEVERITIES.indexOf(severity); return i < 0 ? SEVERITIES.length : i; };
const toolRank = (id) => { const i = TOOL_ORDER.indexOf(id); return i < 0 ? TOOL_ORDER.length : i; };
const lower = (s) => String(s || '').toLowerCase();
// a package's name as two tools may spell it (PyPI: Flask_Cors, flask-cors and flask.cors are one package)
const packageKey = (s) => lower(s).replace(/[-_.]+/g, '-');
const hash = (text) => crypto.createHash('sha1').update(text).digest('hex').slice(0, 16);

const fileOf = (root, projectId) => path.join(root, path.basename(String(projectId)), 'findings.json');
/** @typedef {{ version: number, lastRun: string | null, tools: Record<string, any>, findings: Record<string, any> }} State */
/** @returns {State} */
const emptyState = () => ({ version: VERSION, lastRun: null, tools: {}, findings: {} });

/** The project's store, an empty one when there is none (or it cannot be read). */
function readState(root, projectId) {
  try {
    const saved = JSON.parse(fs.readFileSync(fileOf(root, projectId), 'utf8'));
    if (!saved || typeof saved !== 'object' || typeof saved.findings !== 'object' || !saved.findings) return emptyState();
    return { ...emptyState(), ...saved, tools: saved.tools || {} };
  } catch {
    return emptyState();
  }
}

/** Saves the store, without the findings fixed more than KEEP_FIXED_DAYS ago. */
function writeState(root, projectId, state, now = new Date()) {
  const limit = now.getTime() - KEEP_FIXED_DAYS * DAY;
  const findings = Object.fromEntries(Object.entries(state.findings).filter(([, f]) => !f.fixedAt || Date.parse(f.fixedAt) > limit));
  const file = fileOf(root, projectId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify({ ...state, version: VERSION, findings }, null, 2)}\n`);
  fs.renameSync(tmp, file);
}

const sameCommit = (a, b) => !a || !b || a.startsWith(b) || b.startsWith(a);

/** #159: two dependency findings name the same vulnerability: the same package and a shared CVE / GHSA id. */
function sameDependency(a, b) {
  return packageKey(a.package) === packageKey(b.package) && (b.ids || []).some((id) => (a.ids || []).includes(id));
}

// whether raw finding `r` and stored finding `f` are the same thing
function sameFinding(f, r) {
  if (f.kind !== r.kind) return false;
  if (r.kind === 'dependency') {
    // 5.3 and 5.3.0 are the same installed version (a lock file's and a resolver's spelling)
    if (f.version && r.version && compareVersions(f.version, r.version) !== 0) return false;
    return sameDependency(f, r);
  }
  if (r.kind === 'secret') {
    if (r.file && f.file) return r.file === f.file && r.line === f.line && sameCommit(f.commit, r.commit);
    return r.ids.some((id) => f.ids.includes(id));
  }
  return f.rule === r.rule && f.file === r.file && f.line === r.line;
}

// the id of a new finding: stable for what it names, safe in a channel argument
function idOf(r) {
  if (r.kind === 'dependency') return hash(`dep:${lower(r.package)}@${r.version}:${[...r.ids].sort()[0] || r.title}`);
  if (r.kind === 'secret') return hash(r.file ? `secret:${r.file}:${r.line}:${r.commit.slice(0, 12)}` : `secret:${r.ids[0] || r.rule}`);
  return hash(`code:${r.rule}:${r.file}:${r.line}`);
}

const first = (reports, pick) => { for (const r of reports) { const v = pick(r); if (v) return v; } return null; };

// the finding's own fields, from what its tools report now (the leading tool's words first)
function merged(f) {
  const reports = Object.values(f.reports).sort((a, b) => toolRank(a.tool) - toolRank(b.tool));
  if (!reports.length) return f;
  const version = first(reports, (r) => r.version) || '';
  const fixedIn = reports.map((r) => r.fixedIn).filter(Boolean).sort(compareVersions)[0] || null;
  const major = isMajorUpgrade(version, fixedIn);
  // #256: the finding's last line when a tool gives a range (no key otherwise, so single-line findings read as before)
  const { endLine: _was, ...own } = f;
  const endLine = first(reports, (r) => r.endLine);
  return {
    ...own,
    ...(endLine ? { endLine } : {}),
    severity: reports.map((r) => r.severity).sort((a, b) => rank(a) - rank(b))[0],
    cvss: reports.map((r) => r.cvss).filter((n) => n != null).sort((a, b) => b - a)[0] ?? null,
    title: first(reports, (r) => r.title) || '',
    package: first(reports, (r) => r.package) || '',
    ecosystem: first(reports, (r) => r.ecosystem) || '',
    version,
    ids: [...new Set(reports.flatMap((r) => r.ids))].sort(),
    rule: first(reports, (r) => r.rule) || '',
    file: first(reports, (r) => r.file) || '',
    line: first(reports, (r) => r.line) || 0,
    commit: first(reports, (r) => r.commit) || '',
    fixedIn,
    major: major ?? first(reports, (r) => (r.major == null ? null : { value: r.major }))?.value ?? null,
    path: reports.map((r) => r.path || []).sort((a, b) => b.length - a.length)[0] || [],
    urls: [...new Set(reports.flatMap((r) => r.urls || []))].slice(0, 5),
    tools: reports.map((r) => r.tool),
  };
}

/**
 * Merges what tool `toolId` found now (`raws`) into `state`; returns the state. `runStamp` names the run (one
 * stamp for the tools of a "Run all"): a finding first seen under the last stamp is new.
 * @param {State} state
 * @param {{ toolId: string, raws: any[], runStamp: string, now?: Date, meta?: object }} run
 */
function applyRun(state, { toolId, raws, runStamp, now = new Date(), meta = {} }) {
  const at = now.toISOString();
  const seen = new Set();
  for (const raw of raws) {
    let f = Object.values(state.findings).find((x) => sameFinding(x, raw));
    if (!f) {
      f = { id: idOf(raw), kind: raw.kind, reports: {}, firstSeen: at, firstRun: runStamp, ids: [], tools: [] };
      // two raws of one run that differ only in what the id leaves out stay one finding
      f = state.findings[f.id] || f;
    }
    f.reports = { ...f.reports, [toolId]: { ...raw, tool: toolId } };
    f = merged(f);
    f.lastSeen = at;
    delete f.fixedAt;
    if (f.accepted && rank(f.severity) < rank(f.accepted.severity)) {
      f.acceptedEnded = { ...f.accepted, why: 'severity', at };
      delete f.accepted;
    }
    state.findings[f.id] = f;
    seen.add(f.id);
  }
  // what this tool reported before and not now: its report leaves; a finding with no report left is fixed
  for (const f of Object.values(state.findings)) {
    if (seen.has(f.id) || !f.reports?.[toolId]) continue;
    const { [toolId]: _gone, ...rest } = f.reports;
    const next = Object.keys(rest).length ? merged({ ...f, reports: rest }) : { ...f, reports: {}, fixedAt: at };
    state.findings[f.id] = next;
  }
  state.tools = { ...state.tools, [toolId]: { lastRun: at, status: 'ok', error: null, count: seen.size, ...meta } };
  state.lastRun = runStamp;
  return state;
}

/**
 * #158: a finding of a repository with this visibility is filed locally, never as a platform issue: a public one or
 * an unknown/missing visibility. The one rule for applyReview's `private` and the Security channel's fileGroup.
 * @param {string | null | undefined} visibility
 */
const keptLocal = (visibility) => !visibility || visibility === 'public' || visibility === 'unknown';

/**
 * #203: adds the code review's non-blocking security findings (review-gate.js notes: a blocker goes back to the
 * developer, never here) as code findings "from the review" (`source: 'review'`, the CWE as rule and id). The same
 * note from two review rounds is one finding (idOf/sameFinding); no tool reports it, so applyRun never marks it
 * fixed. #158: `private` unless the repository is known to be private (a public or unknown one never gets a public
 * issue). Returns the state.
 * @param {State} state
 * @param {{ findings: any[] | null, runId?: string | null, visibility?: string | null, now?: Date }} review
 */
function applyReview(state, { findings, runId = null, visibility = null, now = new Date() }) {
  const at = now.toISOString();
  for (const note of reviewGate.notes(findings)) {
    const cwe = String(note.cwe || '').trim();
    const raw = { kind: 'code', rule: cwe, file: String(note.file || ''), line: Number.isInteger(note.line) ? note.line : 0 };
    const known = Object.values(state.findings).find((x) => sameFinding(x, raw));
    const f = known || { id: idOf(raw), ...raw, reports: {}, firstSeen: at, firstRun: state.lastRun, tools: [] };
    state.findings[f.id] = {
      ...f,
      source: f.source || 'review',
      ids: [...new Set([...(f.ids || []), cwe].filter(Boolean))],
      severity: SEVERITIES.includes(note.severity) ? note.severity : (f.severity || 'medium'),
      title: f.title || `${cwe} in ${raw.file}`.trim(),
      fix: String(note.fix || f.fix || ''),
      runId: runId || f.runId || null,
      private: keptLocal(visibility),
      lastSeen: at,
    };
  }
  return state;
}

/** Records that tool `toolId` failed now: its earlier findings stay as they are. */
function applyFailure(state, { toolId, error, now = new Date(), meta = {} }) {
  const before = state.tools[toolId] || {};
  state.tools = { ...state.tools, [toolId]: { ...before, ...meta, status: 'failed', error: String(error || 'failed').slice(0, 500), failedAt: now.toISOString() } };
  return state;
}

function findingOf(state, id) {
  const f = state.findings[String(id)];
  if (!f) throw new Error(`Unknown finding: ${id}`);
  return f;
}

/**
 * The owner accepts the risk of finding `id` until `until` (a date), with a reason. Throws without a reason or
 * with an end date that is not in the future.
 */
function acceptRisk(state, id, { reason, until, now = new Date() }) {
  const f = findingOf(state, id);
  const text = String(reason || '').trim().slice(0, MAX_REASON);
  if (!text) throw new Error('Say why the risk is accepted.');
  const end = new Date(until);
  if (Number.isNaN(end.getTime()) || end.getTime() <= now.getTime()) throw new Error('The end date of an accepted risk is in the future.');
  f.accepted = { reason: text, at: now.toISOString(), until: end.toISOString(), severity: f.severity };
  delete f.acceptedEnded;
  return f;
}

/** The accepted risk of finding `id` ends now. */
function reopen(state, id) {
  const f = findingOf(state, id);
  delete f.accepted;
  delete f.acceptedEnded;
  return f;
}

/**
 * Findings `ids` were filed as `issue`. #158: `where` ('local' | 'advisory' | 'platform') and `visibility` (the
 * repository's, the why) are kept when given; an advisory has no issue, its `advisoryUrl` instead. #170: `packageId`
 * (security-packages.js) names the suggested package filed as one issue; `at` an earlier filing's time (a finding
 * that joins a package keeps the package's).
 * @param {any} state
 * @param {string[]} ids
 * @param {{ issue: any, issueUrl?: string | null, where?: string | null, visibility?: string | null,
 *   advisoryUrl?: string | null, packageId?: string | null, at?: string | null, now?: Date }} filed
 */
function setFiled(state, ids, { issue, issueUrl = null, where = null, visibility = null, advisoryUrl = null, packageId = null, at = null, now = new Date() }) {
  const more = { ...(where ? { where } : {}), ...(visibility ? { visibility } : {}), ...(advisoryUrl ? { advisoryUrl } : {}), ...(packageId ? { packageId } : {}) };
  for (const id of ids) findingOf(state, id).filed = { issue: issue == null ? null : Number(issue), issueUrl, ...more, at: at || now.toISOString() };
  return state;
}

/**
 * Notes the filed findings whose issue closed or whose PR merged (`doneOf(filed)` → truthy): fixed from now,
 * unless a tool reports them again in a later run. True when the store changed.
 */
function noteDone(state, doneOf, now = new Date()) {
  let changed = false;
  for (const f of Object.values(state.findings)) {
    if (!f.filed || f.filed.doneAt || !doneOf(f.filed)) continue;
    f.filed = { ...f.filed, doneAt: now.toISOString() };
    changed = true;
  }
  return changed;
}

// the upgrade (or other fix) that closes a finding: findings that share it are filed as one issue
function fixGroupOf(f) {
  if (f.kind === 'dependency' && f.fixedIn) return `upgrade:${packageKey(f.package)}@${f.fixedIn}`;
  return `finding:${f.id}`;
}

/** #159: a dependency finding with a MAL- id is a malicious package (removed, never upgraded). */
const isMalicious = (f) => f.kind === 'dependency' && (f.ids || []).some((id) => /^MAL-/i.test(String(id)));

/**
 * The findings as the tab reads them → { findings, counts }. Each finding: its fields, `state`, `group` (the fix it
 * shares), `fixedDate` and `acceptedExpired` (its accepted risk ended at its date). `filedOf(filed)` adds where
 * a filed finding's issue is (its stage, its issue's and PR's state).
 */
// whether the tab shows finding `f`: not when every tool that reports it is temporarily disabled (a review note, with
// no tool, is shown)
const shownNow = (f) => !(f.tools || []).length || !f.tools.every((id) => isPaused(id));

function view(state, { now = new Date(), filedOf = (x) => x } = {}) {
  const recent = now.getTime() - RECENT_FIXED_DAYS * DAY;
  const findings = Object.values(state.findings).filter(shownNow).map((f) => {
    const { reports, firstRun, ...rest } = f;
    const s = stateOf(f, state, now);
    const fixedDate = s === 'fixed' ? f.fixedAt || f.filed?.doneAt || null : null;
    return {
      ...rest,
      state: s,
      group: fixGroupOf(f),
      fixedDate,
      acceptedExpired: !!f.accepted && s !== 'accepted' && s !== 'fixed',
      filed: f.filed ? filedOf(f.filed) : null,
    };
  }).sort((a, b) => rank(a.severity) - rank(b.severity) || (b.cvss || 0) - (a.cvss || 0) || a.id.localeCompare(b.id));
  const open = findings.filter((f) => f.state === 'new' || f.state === 'known');
  const counts = {
    open: open.length,
    new: open.filter((f) => f.state === 'new').length,
    filed: open.filter((f) => f.filed).length,
    accepted: findings.filter((f) => f.state === 'accepted').length,
    fixed: findings.filter((f) => f.state === 'fixed').length,
    fixedRecently: findings.filter((f) => f.state === 'fixed' && Date.parse(f.fixedDate || '') > recent).length,
    severity: Object.fromEntries(SEVERITIES.map((s) => [s, open.filter((f) => f.severity === s).length])),
    worst: open.length ? open[0].severity : null,
  };
  return { findings, counts };
}

module.exports = {
  acceptRisk,
  applyFailure,
  applyReview,
  applyRun,
  emptyState,
  fixGroupOf,
  isMalicious,
  keptLocal,
  noteDone,
  packageKey,
  readState,
  reopen,
  sameDependency,
  setFiled,
  stateOf,
  view,
  writeState,
};
