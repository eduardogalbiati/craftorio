// @ts-check
// The docs an issue expects, checked before the code review without an agent (#757): the
// `type: docs_check` step (packages/engine/engine/run/machine-steps.js runDocsCheckStep; the
// `docs_check` step of workflows/feature.yaml and the AI Development heroes, next to rule_check).
// - parseExpectedFiles(text): the paths listed under every `## Expected files` section of the run's
//   task (one issue body or several): #647 every backticked path of each list item (files, folders,
//   patterns; past the first span of a line only a path with a folder, never a bare name, a command,
//   a call or a setting), `(new)` markers dropped, directories kept with their trailing slash, each
//   path once; expectedEntries(text): the same with `isNew` (#640: the Roadmap never looks for a file
//   the issue creates) and `lead` (the first path of its line);
// - touches(entry, file): a file answers an entry (the same path, under a folder entry, or matched by a
//   pattern entry, `src/*.js`);
// - docsEntries(paths): only the docs among them (under docs/, README.md, any *.md); expectedDocs(text):
//   the docs among the first path of each line (#647: the docs check expects no more than before);
// - checkExpectedDocs({ text, changed, leftOut }): `skipped` without docs to expect, `pass` when the
//   diff touches at least one expected doc (a directory entry is satisfied by any file under it) or
//   every untouched doc is declared in left_out with a reason, `missing` otherwise; the message
//   starts with the counts the timeline shows ("docs expected: 2, touched: 0").
// The issues written with the issue-creator skill list their files under `## Expected files` (#429).

'use strict';

// a body's section title, the same rule as the dependency links' sections (#381)
const { HEADING } = require('@craftorio/shared/issue-links');
const { globMatcher } = require('@craftorio/shared/globs');
const EXPECTED = /^expected files\b/i;
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/;

const norm = (p) => String(p ?? '').trim().replace(/\\/g, '/').replace(/^\.\//, '');

const NEW_MARK = /\s*\(new\)\s*$/i;
const CODE = /`([^`]+)`(\s*\(new\))?/gi;
// #647: never a path: a command or prose (a space), a call `f()`, a setting `a=b`, a URL
const NOT_PATH = /\s|[()=]|:\/\//;
// #647: past the first span of a line only a path with a folder counts (`src/a.js`, `src/`, `src/*.js`), never a bare
// name beside its folder (`expected-files.js`), a package (`@scope/name`), a placeholder (`<dir>/x`), a home, absolute
// or drive path, a variable or an option
const LATER_PATH = /^(?![@~/$-]|[A-Za-z]:)[^<>$]*\/[^<>$]*$/;

/**
 * #640: the entries under every `## Expected files` section, in order, each path once: `isNew` when the
 * issue marks it `(new)`, inside the backticks or right after them (a file the issue creates).
 * #647: every path of a list item counts, in any position; `lead` when the path is the first span of its line (the
 * only one read before, what the docs check still expects).
 * @param {string} text
 * @returns {Array<{ path: string, isNew: boolean, lead: boolean }>}
 */
function expectedEntries(text) {
  /** @type {Array<{ path: string, isNew: boolean, lead: boolean }>} */
  const out = [];
  let inSection = false;
  for (const line of String(text || '').split(/\r?\n/)) {
    const heading = HEADING.exec(line);
    if (heading) {
      inSection = EXPECTED.test(heading[1]);
      continue;
    }
    if (!inSection) continue;
    const item = LIST_ITEM.exec(line);
    if (!item) continue;
    let index = 0;
    for (const code of item[1].matchAll(CODE)) {
      const lead = index === 0;
      index += 1;
      const p = norm(code[1].replace(NEW_MARK, ''));
      if (!p || NOT_PATH.test(p) || (!lead && !LATER_PATH.test(p))) continue;
      const isNew = NEW_MARK.test(code[1]) || !!code[2];
      const seen = out.find((e) => e.path === p);
      if (!seen) out.push({ path: p, isNew, lead });
      else if (lead) seen.lead = true;
    }
  }
  return out;
}

/**
 * The paths under every `## Expected files` section of the text, in order, each once.
 * @param {string} text
 * @returns {string[]}
 */
function parseExpectedFiles(text) {
  return expectedEntries(text).map((e) => e.path);
}

/**
 * #647: the docs the docs check expects: the docs among the first path of each line, as before every path of a line
 * counted (a doc named further on a line is context, "see `docs/x.md`", not a doc to write).
 * @param {string} text
 * @returns {string[]}
 */
function expectedDocs(text) {
  return docsEntries(expectedEntries(text).filter((e) => e.lead).map((e) => e.path));
}

/**
 * The docs among the paths: under docs/ (docs/readme/ included), README.md, any *.md.
 * @param {string[]} paths
 * @returns {string[]}
 */
function docsEntries(paths) {
  return (Array.isArray(paths) ? paths : []).map(norm).filter((p) => p.startsWith('docs/') || /(^|\/)README\.md$/i.test(p) || /\.md$/i.test(p));
}

const isGlob = (/** @type {string} */ p) => /[*?]/.test(p);
// the glob comes from an issue's text: globMatcher never backtracks (a RegExp could stall the dispatch)
const MATCHERS = new Map();
const matcher = (/** @type {string} */ glob) => {
  if (!MATCHERS.has(glob)) {
    if (MATCHERS.size >= 256) MATCHERS.delete(MATCHERS.keys().next().value);
    MATCHERS.set(glob, globMatcher(glob));
  }
  return MATCHERS.get(glob);
};

// a changed file answers an expected entry: the same path, or a file under it (a folder, written with its slash or
// not); #647: a pattern (`src/*.js`) answers the files it matches and the files under a folder it matches
const touches = (/** @type {string} */ entry, /** @type {string} */ file) => {
  const e = norm(entry);
  const f = norm(file);
  if (!e || !f) return false;
  const base = e.replace(/\/$/, '');
  if (isGlob(e)) return matcher(e.endsWith('/') ? `${e}**` : e).test(f) || matcher(`${base}/**`).test(f);
  return f === e || f.startsWith(`${base}/`);
};

const escapeRe = (/** @type {string} */ s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// the path as a whole word: after the start, a space, a backtick, a quote or '('; before the end,
// a space or punctuation ('/' only after a directory entry, which carries its own slash)
const PATH_BEFORE = '(?:^|[\\s`\'"(])';
const PATH_AFTER = '(?=$|[\\s`\'")\\],;:!?]|\\.(?:\\s|$))';
/** @type {(entry: string, text: string) => boolean} */
const namesPath = (entry, text) => {
  if (entry.endsWith('/')) {
    const dir = escapeRe(entry.slice(0, -1));
    return new RegExp(`${PATH_BEFORE}${dir}(?:/|${PATH_AFTER})`).test(text);
  }
  return new RegExp(`${PATH_BEFORE}${escapeRe(entry)}${PATH_AFTER}`).test(text);
};

// a left_out item with a reason that names the entry (its path, or a directory without the slash)
/** @type {(entry: string, leftOut: Array<{ requirement?: string, reason?: string }>) => boolean} */
const declared = (entry, leftOut) => (Array.isArray(leftOut) ? leftOut : []).some((g) => {
  if (!g || !String(g.reason ?? '').trim()) return false;
  return namesPath(entry, String(g.requirement ?? '').replace(/\\/g, '/'));
});

/**
 * The docs check of a run: the docs the task expects against the run's changed files.
 * @param {{ text?: string, changed?: string[], leftOut?: Array<{ requirement?: string, reason?: string }> }} args
 * @returns {{ status: 'pass' | 'missing' | 'skipped', expected: string[], touched: string[], declared: string[], missing: string[], message: string }}
 */
function checkExpectedDocs({ text = '', changed = [], leftOut = [] } = {}) {
  const expected = expectedDocs(text);
  const files = Array.isArray(changed) ? changed : [];
  const touched = expected.filter((e) => files.some((f) => touches(e, f)));
  const counts = `docs expected: ${expected.length}, touched: ${touched.length}`;
  if (!expected.length) {
    return { status: 'skipped', expected, touched, declared: [], missing: [], message: `${counts}. Docs check skipped: the issue lists no docs under ## Expected files.` };
  }
  if (touched.length) {
    return { status: 'pass', expected, touched, declared: [], missing: [], message: `${counts}. The diff touches ${touched.join(', ')}.` };
  }
  const excused = expected.filter((e) => declared(e, leftOut));
  const missing = expected.filter((e) => !excused.includes(e));
  if (!missing.length) {
    return { status: 'pass', expected, touched, declared: excused, missing, message: `${counts}. Every expected doc is in left_out with a reason (${excused.join(', ')}): the reviewer judges it.` };
  }
  const lines = [
    `${counts}. The issue expects these docs; none changed:`,
    ...missing.map((m) => `- ${m}`),
    'Write them (a directory entry: any file under it), or put each one you leave out in left_out with its reason.',
  ];
  return { status: 'missing', expected, touched, declared: excused, missing, message: lines.join('\n') };
}

module.exports = {
  checkExpectedDocs,
  docsEntries,
  expectedDocs,
  expectedEntries,
  parseExpectedFiles,
  touches,
};
