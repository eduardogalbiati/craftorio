// @ts-check
// The project panel's grades (#597): a letter from A to E for security, quality, tests and activity, each with its
// word, the fact that weighs most in one sentence and what would raise it, by the fixed rules of the design
// (craftorio-docs, intents/2026-12-10-project-import/assets/notas-das-caixas.md). No data, no grade: "not known yet"
// with what is missing, at the end of the list. Three suggestions (start, important, safe) come from the same facts,
// with no model. Nothing new is run: readProjectGrades reads what the analyses already keep and says from when.
'use strict';

const fs = require('fs');
const path = require('path');
const { SEVERITIES, isOpen } = require('@craftorio/shared/security-finding-state');

const LETTERS = ['A', 'B', 'C', 'D', 'E'];
// one stable word per letter: how much the box asks for, never how good the team is
const WORDS = { A: 'In order', B: 'Small adjustments', C: 'Needs attention', D: 'Needs priority', E: 'Start here' };
const NOT_KNOWN = 'Not known yet';
const DAY = 24 * 60 * 60 * 1000;
// quality: problem files per hundred, the upper bound of A (exclusive), then B, C and D (inclusive)
const QUALITY_STEPS = [1, 3, 6, 12];
// activity: the median days to close a pull request for A, B, C and D (inclusive)
const ACTIVITY_DAYS = [1, 2, 7, 30];
const MIN_PULLS = 5;
const WINDOW_DAYS = 30;
const SHOWN = 3;

const severityRank = (s) => { const i = SEVERITIES.indexOf(s); return i < 0 ? SEVERITIES.length : i; };

const stepDown = (grade) => LETTERS[Math.min(LETTERS.indexOf(grade) + 1, LETTERS.length - 1)];
const list = (items) => items.slice(0, SHOWN).join(', ') + (items.length > SHOWN ? ` and ${items.length - SHOWN} more` : '');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * @param {string} key
 * @param {string} grade
 * @param {{ reason: string, raise?: string | null, asOf?: string | null, partial?: boolean }} facts
 */
function known(key, grade, { reason, raise = null, asOf = null, partial = false }) {
  return { key, grade, word: WORDS[grade], known: true, partial, reason, raise: grade === 'A' ? null : raise, missing: null, asOf: asOf || null };
}

/**
 * @param {string} key
 * @param {string} missing
 * @param {string | null} [asOf]
 */
function notKnown(key, missing, asOf = null) {
  return { key, grade: null, word: NOT_KNOWN, known: false, partial: false, reason: missing, raise: null, missing, asOf };
}

// --- security: the worst thing open decides, not the count --------------------------------------------------------

const isSerious = (f) => f.kind === 'secret' || f.severity === 'critical';
const nameOf = (f) => (f.kind === 'dependency' ? f.package : f.file) || f.rule || f.id;

function fixOf(f) {
  if (f.kind === 'secret') return `remove the secret from ${f.file} and rotate it`;
  if (f.kind === 'dependency' && f.fixedIn) return `upgrade ${f.package} to ${f.fixedIn}`;
  return `fix ${nameOf(f)}`;
}
const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1);

function securityBox(store, now) {
  if (!store || !store.lastRun) return notKnown('security', 'No security analysis has run on this project yet.');
  // the most severe first, so the reason names the worst thing open
  const open = Object.values(store.findings || {})
    .filter((f) => isOpen(f, store, now))
    .sort((a, b) => severityRank(a.severity) - severityRank(b.severity) || String(a.id).localeCompare(String(b.id)));
  const asOf = store.lastRun;
  if (!open.length) return known('security', 'A', { reason: 'Nothing open in the last security analysis.', asOf });
  const serious = open.filter(isSerious);
  if (serious.length) {
    const what = serious.map((f) => (f.kind === 'secret' ? `a secret in ${f.file}` : `a ${f.severity} flaw in ${nameOf(f)}`));
    return known('security', serious.length > 1 ? 'E' : 'D', {
      reason: `${plural(serious.length, 'serious thing')} open: ${list(what)}.`,
      raise: `${sentence(list(serious.map(fixOf)))}.`,
      asOf,
    });
  }
  const flaw = open.find((f) => f.severity !== 'low');
  if (flaw) {
    const ready = flaw.kind === 'dependency' && flaw.fixedIn ? `, fixed in ${flaw.fixedIn}` : '';
    return known('security', 'C', {
      reason: `A known ${flaw.severity} flaw in ${nameOf(flaw)}${ready}.`,
      raise: `${sentence(fixOf(flaw))}.`,
      asOf,
    });
  }
  return known('security', 'B', {
    reason: `Only light points open (${plural(open.length, 'low finding')}).`,
    raise: `${sentence(list(open.map(fixOf)))}.`,
    asOf,
  });
}

// --- quality: by proportion, so a big repository is not graded worse for its size --------------------------------

function qualityBox(facts) {
  if (!facts || !facts.files) return notKnown('quality', 'No quality analysis has read this project\'s files yet.', facts?.asOf || null);
  const problems = facts.problemFiles || [];
  const perHundred = (problems.length * 100) / facts.files;
  const at = QUALITY_STEPS.findIndex((top, i) => (i === 0 ? perHundred < top : perHundred <= top));
  const grade = LETTERS[at === -1 ? LETTERS.length - 1 : at];
  const rounded = Math.round(perHundred * 10) / 10;
  return known('quality', grade, {
    reason: `${rounded} of every 100 files have something that gets in the way of changing them (${problems.length} of ${facts.files}).`,
    raise: `Simplify ${list(problems.map((p) => p.path))}.`,
    asOf: facts.asOf,
  });
}

// --- tests: the sensitive parts that have them; partial until a probe ran -------------------------------------------

function testsBox(facts, probe) {
  const asOf = probe?.asOf || facts?.asOf || null;
  if (!facts) return notKnown('tests', 'No analysis has read this project\'s tests yet.', asOf);
  const parts = facts.parts || [];
  const partial = !probe;
  if (!parts.length) {
    if (facts.testFiles) return notKnown('tests', 'The tests cannot be linked to the parts of the code yet.', asOf);
    return known('tests', 'E', { reason: 'The repository has no tests at all.', raise: 'Add tests to the most sensitive part first.', asOf, partial });
  }
  const without = parts.filter((p) => p.tests === 'none');
  const few = parts.filter((p) => p.tests === 'few');
  let grade = without.length * 2 > parts.length ? 'D' : without.length ? 'C' : few.length ? 'B' : 'A';
  const weak = [...without, ...few].map((p) => p.path);
  let reason = weak.length
    ? `${without.length ? `${without.length} of ${parts.length} sensitive parts have no tests` : `${few.length} of ${parts.length} sensitive parts have few tests`}.`
    : `All ${parts.length} sensitive parts have tests.`;
  let raise = weak.length ? `Add tests to ${list(weak)}.` : null;
  if (probe && (probe.failingTests > 0 || probe.unnoticedBreak)) {
    grade = stepDown(grade);
    const why = probe.failingTests > 0 ? `${plural(probe.failingTests, 'test')} fail today` : 'a break on purpose went unnoticed';
    reason = `${reason.slice(0, -1)}, and ${why}.`;
    raise = probe.failingTests > 0 ? 'Fix the tests that fail today.' : 'Add a test that catches the break the probe made.';
  }
  return known('tests', grade, { reason, raise, asOf, partial });
}

// --- activity: how long half the pull requests take, about the whole team --------------------------------------------

function duration(ms) {
  const hours = Math.round(ms / (60 * 60 * 1000));
  return hours < 48 ? plural(hours, 'hour') : plural(Math.round(ms / DAY), 'day');
}

function activityBox(facts, now) {
  const asOf = facts?.asOf || null;
  if (!facts) return notKnown('activity', 'No analysis has read this project\'s pull requests yet.');
  const pulls = facts.pulls || [];
  if (!pulls.length) return notKnown('activity', 'No pull requests: you work straight on main.', asOf);
  const since = now.getTime() - WINDOW_DAYS * DAY;
  const times = pulls
    .filter((p) => p.closedAt && Date.parse(p.closedAt) >= since && Date.parse(p.closedAt) <= now.getTime())
    .map((p) => Date.parse(p.closedAt) - Date.parse(p.createdAt))
    .filter((ms) => ms >= 0)
    .sort((a, b) => a - b);
  if (times.length < MIN_PULLS) {
    return notKnown('activity', `Only ${plural(times.length, 'pull request')} closed in the last ${WINDOW_DAYS} days; ${MIN_PULLS} are needed.`, asOf);
  }
  const mid = Math.floor(times.length / 2);
  const median = times.length % 2 ? times[mid] : (times[mid - 1] + times[mid]) / 2;
  const at = ACTIVITY_DAYS.findIndex((days) => median <= days * DAY);
  let grade = LETTERS[at === -1 ? LETTERS.length - 1 : at];
  let reason = `Half the pull requests close within ${duration(median)}.`;
  let raise = 'Keep pull requests small so they close in a day.';
  const stalled = pulls.filter((p) => !p.closedAt && now.getTime() - Date.parse(p.createdAt) > 2 * median);
  if (stalled.length) {
    grade = stepDown(grade);
    reason = `Half the pull requests close within ${duration(median)}, and ${plural(stalled.length, 'pull request')} stand open for more than twice that.`;
    raise = `Close or finish ${list(stalled.map((p) => `#${p.number}`))}.`;
  }
  // about the team: no author is copied into the box
  return known('activity', grade, { reason, raise, asOf });
}

// --- the suggestions ------------------------------------------------------------------------------------------------

// safe to do first: adding tests changes no behaviour, an upgrade with its fix ready is a known step
const SAFE = ['tests', 'security', 'quality'];

function suggestionsOf(boxes) {
  const graded = boxes.filter((b) => b.known && b.grade !== 'A');
  const out = [];
  const add = (kind, b) => out.push({ kind, box: b.key, title: b.raise, reason: b.reason });
  if (graded[0]) add('start', graded[0]);
  if (graded[1]) add('important', graded[1]);
  const used = new Set(out.map((s) => s.box));
  const safe = SAFE.map((key) => graded.find((b) => b.key === key)).find((b) => b && !used.has(b.key));
  if (safe) add('safe', safe);
  return out;
}

/**
 * The project panel's grades from the facts the analyses keep → { boxes, suggestions }. Pure: `now` is the only
 * clock. facts: { security: the store as findings.json keeps it, quality: { asOf, files, problemFiles },
 * tests: { asOf, testFiles, parts }, probe: { asOf, failingTests, unnoticedBreak }, activity: { asOf, pulls } },
 * each null when no analysis keeps it. Boxes from the worst known grade to the best, then the ones not known yet.
 * @param {any} facts
 * @param {{ now?: Date }} [options]
 */
function gradeProject(facts, { now = new Date() } = {}) {
  const f = facts || {};
  const all = [securityBox(f.security, now), qualityBox(f.quality), testsBox(f.tests, f.probe), activityBox(f.activity, now)];
  const rank = (b) => (b.known ? LETTERS.length - LETTERS.indexOf(/** @type {string} */ (b.grade)) : LETTERS.length + 1);
  // the order of `all` breaks ties: security, quality, tests, activity
  const boxes = all.map((b, i) => ({ b, i })).sort((x, y) => rank(x.b) - rank(y.b) || x.i - y.i).map((x) => x.b);
  return { boxes, suggestions: suggestionsOf(boxes) };
}

/**
 * A project's grades from what the workspace's analyses already keep: the security findings
 * (<workspace>/security/<id>/findings.json). Quality, tests, probe and activity are not kept by any analysis yet:
 * their boxes say "not known yet". Runs nothing.
 * @param {string} workspaceRoot
 * @param {string} projectId
 * @param {{ now?: Date }} [options]
 */
function readProjectGrades(workspaceRoot, projectId, { now = new Date() } = {}) {
  // the store domains/security/security-findings.js keeps; read here because security requires project
  let security = null;
  try {
    const file = path.join(workspaceRoot, 'security', path.basename(String(projectId)), 'findings.json');
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (saved && typeof saved === 'object' && saved.findings && typeof saved.findings === 'object') security = saved;
  } catch {
    // no store yet, or one that cannot be read: the security box is not known yet
  }
  return gradeProject({ security, quality: null, tests: null, probe: null, activity: null }, { now });
}

module.exports = {
  gradeProject,
  readProjectGrades,
};
