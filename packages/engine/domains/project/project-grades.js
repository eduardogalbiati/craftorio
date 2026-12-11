// @ts-check
// The project panel's grades (#597): a letter from A to E for security, quality, tests and activity, each with its
// word, the fact that weighs most in one sentence and what would raise it, by the fixed rules of the design
// (craftorio-docs, intents/2026-12-10-project-import/assets/notas-das-caixas.md). No data, no grade: "not known yet"
// with what is missing, at the end of the list. Three suggestions (start, important, safe) come from the same facts,
// with no model. Nothing new is run: readProjectGrades reads what the analyses already keep and says from when.
// The texts follow the interface language (#329: project_grades.* of packages/shared/i18n, option `lang`).
// Security counts what the Security tab shows (shownNow: not the findings only paused tools report).
'use strict';

const I18n = require('@craftorio/shared/i18n');
const {
  bySeverity,
  isMalicious,
  isOpen,
  shownNow,
} = require('@craftorio/shared/security-finding-state');
const { readSecurityStore, securityRoot } = require('../security-store/security-store');

const LETTERS = ['A', 'B', 'C', 'D', 'E'];
const DAY = 24 * 60 * 60 * 1000;
// quality: problem files per hundred, the upper bound of A (exclusive), then B, C and D (inclusive)
const QUALITY_STEPS = [1, 3, 6, 12];
// activity: the median days to close a pull request for A, B, C and D (inclusive)
const ACTIVITY_DAYS = [1, 2, 7, 30];
const MIN_PULLS = 5;
const WINDOW_DAYS = 30;
const SHOWN = 3;

const stepDown = (grade) => LETTERS[Math.min(LETTERS.indexOf(grade) + 1, LETTERS.length - 1)];
const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/** The texts of one grading, in language `lang` (undefined: the interface's). */
function textsOf(lang) {
  const t = (key, params) => I18n.t(`project_grades.${key}`, params || null, lang);
  const list = (items) => {
    const shown = items.slice(0, SHOWN).join(', ');
    return items.length > SHOWN ? t('list_more', { list: shown, count: items.length - SHOWN }) : shown;
  };
  const and = (first, second) => t('and', { first, second });
  return { t, list, and };
}

/**
 * @param {any} tx
 * @param {string} key
 * @param {string} grade
 * @param {{ reason: string, raise?: string | null, asOf?: string | null, partial?: boolean, safe?: boolean }} facts
 */
function known(tx, key, grade, { reason, raise = null, asOf = null, partial = false, safe = false }) {
  const raised = grade === 'A' ? null : raise;
  return { key, grade, word: tx.t(`word_${grade}`), known: true, partial, reason, raise: raised, missing: null, asOf: asOf || null, safe: !!raised && safe };
}

/**
 * @param {any} tx
 * @param {string} key
 * @param {string} missing
 * @param {string | null} [asOf]
 */
function notKnown(tx, key, missing, asOf = null) {
  return { key, grade: null, word: tx.t('not_known'), known: false, partial: false, reason: missing, raise: null, missing, asOf, safe: false };
}

// --- security: the worst thing open decides, not the count --------------------------------------------------------

const isSerious = (f) => f.kind === 'secret' || f.severity === 'critical';
// a known, safe step: an upgrade with its fix ready, never a major one (security-issue.js)
const isSafeFix = (f) => f.kind === 'dependency' && !!f.fixedIn && !f.major && !isMalicious(f);

function securityTexts(tx) {
  const placeOf = (f) => f.file || tx.t('the_repository');
  const nameOf = (f) => (f.kind === 'dependency' ? f.package : f.file) || f.rule || f.id || tx.t('the_repository');
  const severityOf = (s) => tx.t(`severity_${s}`);
  const fixOf = (f) => {
    if (f.kind === 'secret') return tx.t('fix_secret', { file: placeOf(f) });
    if (isMalicious(f)) return tx.t('fix_remove_package', { package: nameOf(f) });
    if (f.kind === 'dependency' && f.fixedIn) return tx.t('fix_upgrade', { package: f.package, version: f.fixedIn });
    return tx.t('fix_other', { name: nameOf(f) });
  };
  return { placeOf, nameOf, severityOf, fixOf };
}

function securityBox(tx, store, now, env) {
  if (!store || !store.lastRun) return notKnown(tx, 'security', tx.t('security_missing'));
  const { placeOf, nameOf, severityOf, fixOf } = securityTexts(tx);
  // what the Security tab shows, the most severe first, so the reason names the worst thing open
  const open = Object.values(store.findings || {})
    .filter((f) => shownNow(f, env) && isOpen(f, store, now))
    .sort(bySeverity);
  const asOf = store.lastRun;
  if (!open.length) return known(tx, 'security', 'A', { reason: tx.t('security_none_open'), asOf });
  const serious = open.filter(isSerious);
  if (serious.length) {
    const what = serious.map((f) => (f.kind === 'secret' ? tx.t('security_secret', { file: placeOf(f) }) : tx.t('security_flaw', { severity: severityOf(f.severity), name: nameOf(f) })));
    return known(tx, 'security', serious.length > 1 ? 'E' : 'D', {
      reason: tx.t('security_serious', { count: serious.length, what: tx.list(what) }),
      raise: `${sentence(tx.list(serious.map(fixOf)))}.`,
      asOf,
      safe: serious.every(isSafeFix),
    });
  }
  const flaw = open.find((f) => f.severity !== 'low');
  if (flaw) {
    const ready = flaw.kind === 'dependency' && flaw.fixedIn;
    const params = { severity: severityOf(flaw.severity), name: nameOf(flaw), version: flaw.fixedIn };
    return known(tx, 'security', 'C', {
      reason: tx.t(ready ? 'security_known_flaw_fixed' : 'security_known_flaw', params),
      raise: `${sentence(fixOf(flaw))}.`,
      asOf,
      safe: isSafeFix(flaw),
    });
  }
  return known(tx, 'security', 'B', {
    reason: tx.t('security_light', { count: open.length }),
    raise: `${sentence(tx.list(open.map(fixOf)))}.`,
    asOf,
    safe: open.every(isSafeFix),
  });
}

// --- quality: by proportion, so a big repository is not graded worse for its size --------------------------------

function qualityBox(tx, facts) {
  if (!facts || !facts.files) return notKnown(tx, 'quality', tx.t('quality_missing'), facts?.asOf || null);
  const problems = facts.problemFiles || [];
  const perHundred = (problems.length * 100) / facts.files;
  const at = QUALITY_STEPS.findIndex((top, i) => (i === 0 ? perHundred < top : perHundred <= top));
  const grade = LETTERS[at === -1 ? LETTERS.length - 1 : at];
  const rate = Math.round(perHundred * 10) / 10;
  return known(tx, 'quality', grade, {
    reason: tx.t('quality_reason', { rate, count: problems.length, files: facts.files }),
    raise: tx.t('quality_raise', { files: tx.list(problems.map((p) => p.path)) }),
    asOf: facts.asOf,
  });
}

// --- tests: the sensitive parts that have them; partial until a probe ran -------------------------------------------

function testsBox(tx, facts, probe) {
  const asOf = probe?.asOf || facts?.asOf || null;
  if (!facts) return notKnown(tx, 'tests', tx.t('tests_missing'), asOf);
  const parts = facts.parts || [];
  const partial = !probe;
  if (!parts.length) {
    // no tests at all is a fact only when the analysis counted them: a missing count is missing data
    if (typeof facts.testFiles !== 'number') return notKnown(tx, 'tests', tx.t('tests_no_count'), asOf);
    if (facts.testFiles > 0) return notKnown(tx, 'tests', tx.t('tests_unlinked'), asOf);
    return known(tx, 'tests', 'E', { reason: tx.t('tests_none'), raise: tx.t('tests_none_raise'), asOf, partial, safe: true });
  }
  const without = parts.filter((p) => p.tests === 'none');
  const few = parts.filter((p) => p.tests === 'few');
  let grade = without.length * 2 > parts.length ? 'D' : without.length ? 'C' : few.length ? 'B' : 'A';
  const weak = [...without, ...few].map((p) => p.path);
  let fact = without.length
    ? tx.t('tests_without', { count: without.length, total: parts.length })
    : few.length ? tx.t('tests_few', { count: few.length, total: parts.length }) : tx.t('tests_all', { total: parts.length });
  let raise = weak.length ? tx.t('tests_raise', { parts: tx.list(weak) }) : null;
  if (probe && (probe.failingTests > 0 || probe.unnoticedBreak)) {
    grade = stepDown(grade);
    const why = probe.failingTests > 0 ? tx.t('tests_failing', { count: probe.failingTests }) : tx.t('tests_unnoticed');
    fact = tx.and(fact, why);
    raise = probe.failingTests > 0 ? tx.t('tests_fix_failing') : tx.t('tests_catch_break');
  }
  // adding tests changes no behaviour: a safe step
  return known(tx, 'tests', grade, { reason: `${fact}.`, raise, asOf, partial, safe: true });
}

// --- activity: how long half the pull requests take, about the whole team --------------------------------------------

function duration(tx, ms) {
  const hours = Math.round(ms / (60 * 60 * 1000));
  return hours < 48 ? tx.t('hours', { count: hours }) : tx.t('days', { count: Math.round(ms / DAY) });
}

function activityBox(tx, facts, now) {
  const asOf = facts?.asOf || null;
  if (!facts) return notKnown(tx, 'activity', tx.t('activity_missing'));
  const pulls = facts.pulls || [];
  if (!pulls.length) return notKnown(tx, 'activity', tx.t('activity_no_pulls'), asOf);
  const since = now.getTime() - WINDOW_DAYS * DAY;
  const times = pulls
    .filter((p) => p.closedAt && Date.parse(p.closedAt) >= since && Date.parse(p.closedAt) <= now.getTime())
    .map((p) => Date.parse(p.closedAt) - Date.parse(p.createdAt))
    .filter((ms) => ms >= 0)
    .sort((a, b) => a - b);
  if (times.length < MIN_PULLS) {
    return notKnown(tx, 'activity', tx.t('activity_few', { count: times.length, days: WINDOW_DAYS, needed: MIN_PULLS }), asOf);
  }
  const mid = Math.floor(times.length / 2);
  const median = times.length % 2 ? times[mid] : (times[mid - 1] + times[mid]) / 2;
  const at = ACTIVITY_DAYS.findIndex((days) => median <= days * DAY);
  let grade = LETTERS[at === -1 ? LETTERS.length - 1 : at];
  let fact = tx.t('activity_median', { time: duration(tx, median) });
  let raise = tx.t('activity_raise');
  const stalled = pulls.filter((p) => !p.closedAt && now.getTime() - Date.parse(p.createdAt) > 2 * median);
  if (stalled.length) {
    grade = stepDown(grade);
    fact = tx.and(fact, tx.t('activity_stalled', { count: stalled.length }));
    raise = tx.t('activity_close', { pulls: tx.list(stalled.map((p) => `#${p.number}`)) });
  }
  // about the team: no author is copied into the box
  return known(tx, 'activity', grade, { reason: `${fact}.`, raise, asOf });
}

// --- the suggestions ------------------------------------------------------------------------------------------------

function suggestionsOf(boxes) {
  const graded = boxes.filter((b) => b.known && b.grade !== 'A');
  const out = [];
  const add = (kind, b) => out.push({ kind, box: b.key, title: b.raise, reason: b.reason });
  if (graded[0]) add('start', graded[0]);
  if (graded[1]) add('important', graded[1]);
  const used = new Set(out.map((s) => s.box));
  // safe to do first: adding tests, or an upgrade with its fix ready that is not a major one (box.safe)
  const safe = graded.find((b) => b.safe && !used.has(b.key));
  if (safe) add('safe', safe);
  return out;
}

/**
 * The project panel's grades from the facts the analyses keep → { boxes, suggestions }. Pure: `now` is the only
 * clock. facts: { security: the store as findings.json keeps it, quality: { asOf, files, problemFiles },
 * tests: { asOf, testFiles, parts }, probe: { asOf, failingTests, unnoticedBreak }, activity: { asOf, pulls } },
 * each null when no analysis keeps it. Boxes from the worst known grade to the best, then the ones not known yet;
 * a box's `safe` says its raise is a safe first step. Options: `lang` (the texts' language, the interface's by
 * default), `env` (the paused security tools, process.env by default).
 * @param {any} facts
 * @param {{ now?: Date, lang?: string, env?: Record<string, string | undefined> }} [options]
 */
function gradeProject(facts, { now = new Date(), lang = undefined, env = process.env } = {}) {
  const f = facts || {};
  const tx = textsOf(lang);
  const all = [securityBox(tx, f.security, now, env), qualityBox(tx, f.quality), testsBox(tx, f.tests, f.probe), activityBox(tx, f.activity, now)];
  const rank = (b) => (b.known ? LETTERS.length - LETTERS.indexOf(/** @type {string} */ (b.grade)) : LETTERS.length + 1);
  // the order of `all` breaks ties: security, quality, tests, activity
  const boxes = all.map((b, i) => ({ b, i })).sort((x, y) => rank(x.b) - rank(y.b) || x.i - y.i).map((x) => x.b);
  return { boxes, suggestions: suggestionsOf(boxes) };
}

/**
 * A project's grades from what the workspace's analyses already keep: the security store (security-store.js, the
 * one reader the security module uses too). Quality, tests, probe and activity are not kept by any analysis yet:
 * their boxes say "not known yet". Runs nothing.
 * @param {string} workspaceRoot
 * @param {string} projectId
 * @param {{ now?: Date, lang?: string, env?: Record<string, string | undefined> }} [options]
 */
function readProjectGrades(workspaceRoot, projectId, options = {}) {
  const security = readSecurityStore(securityRoot(workspaceRoot), projectId);
  return gradeProject({ security, quality: null, tests: null, probe: null, activity: null }, options);
}

module.exports = {
  gradeProject,
  readProjectGrades,
};
