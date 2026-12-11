// The E2E selection of a run (#218): the files a branch changed → the screen suites of
// e2e-suites.json whose `sources` globs match one of them (a changed feature file: the suite that holds
// it, e2e-inventory.js suitesOfFile, #217). scripts/e2e.js uses it for `--changed <base>` and
// `--screens <a,b>`; the grep it builds is
//   @issue-<n>(?![0-9])|…|@screen-<suite>(?![-a-z])|…|@smoke
// the smoke set always, each chosen suite's tag anchored (@screen-run never selects
// @screen-run-pull-requests), the run's own issues anchored (#93). A change that matches no suite
// (the engine, docs) runs the smoke set only; a project without e2e-suites.json keeps the old
// `@issue-<n>|@smoke` selection. Each chosen suite carries the files that matched it: the step's log
// says why, with the suite's size and, after a whole run left a results.json, its time (`suiteLines`,
// `suiteSizes`: the bound of 25 scenarios per suite is reached by the merges of the later steps).
// A changed file every screen loads (#522: e2e-suites.json `everyScreen`, packages/engine/engine/e2e-wide.js,
// e.g. packages/shared/) takes every suite, `wide` naming those files; a file a suite names stays narrow.
//   selectE2e({ root, files, issues, screens, everyScreen }) → { grep, suites: [{ suite, files }], wide: [file] }
//   everyScreen: false (a run of a project whose e2e-suites.json says `"everyScreenInRuns": false`): `wide` still
//   names those files but takes no suite, only the screens touched and @smoke; every suite runs on main in batches
//   screenSuites(suites, name)                   a --screens name → that suite, or its sub-suites (#221)
//   suiteSizes(root, names)                      { <suite>: { scenarios, ms } } (ms null without times)
//   changedFiles(base, root)                     the files changed since base (affected-tests.js's)
// One map (#248): a screen module of fronts/modules.json is the screen E2E suite(s) of its `suites`, so
// its `files` and those suites' `sources` must select each other:
//   moduleSuites(root, files)                    the suites (names) of the screen module holding each file
//   checkScreenModules(root)                     [{ file, message }]: a module file no suite of the module's
//                                                `sources` matches (selectE2e would not run its suite), a
//                                                suite of a module with no file of the module in its sources,
//                                                a suite no module names (npm run check, `screen-modules`)

'use strict';

const fs = require('fs');
const path = require('path');
const { changedFiles: changedSince } = require('@craftorio/engine/engine/affected-tests');
const { everyScreenFiles } = require('@craftorio/engine/engine/e2e-wide');
const { globToRegExp } = require('@craftorio/shared/globs');
const { frontModules, frontModulesOf, frontSourceFiles } = require('./source-tree');
const {
  featureFiles,
  inventory,
  parseFeature,
  readSuites,
  suitesOfFile,
} = require('./e2e-inventory');

const RESULTS = '.test-output/e2e/results.json';
const slash = (f) => String(f).replace(/\\/g, '/');

// whether a changed file belongs to the suite: a feature file by its folder (suitesOfFile), any
// file by the suite's source globs
function matches(s, res, file) {
  if (/\.feature$/i.test(file) && suitesOfFile([s], file).length) return true;
  return res.some((re) => re.test(file));
}

/** The grep of the issues and the suite names, the smoke set always (anchored tags). */
function grepOf(issues = [], suites = []) {
  return [
    ...issues.map((n) => `@issue-${n}(?![0-9])`),
    ...suites.map((s) => `@screen-${s}(?![-a-z])`),
    '@smoke',
  ].join('|');
}

/**
 * The suites a `--screens` name stands for: the suite itself, else the sub-suites split from it (the
 * entries whose `parent` is that name, #221: `roadmap` → roadmap-board, roadmap-items…); [] when unknown.
 */
function screenSuites(known, name) {
  if (known.some((s) => s.suite === name)) return [name];
  return known.filter((s) => s.parent === name).map((s) => s.suite);
}

/**
 * The changed files mapped to suites: each suite once, with the files that matched it, sorted by name.
 * `screens` names suites directly (`--screens`): kept when e2e-suites.json knows them, with no files;
 * the name of a split suite stands for its sub-suites (screenSuites).
 */
function selectE2e({ root, files = [], issues = [], screens = [], everyScreen = true } = {}) {
  const known = readSuites(root);
  const chosen = new Map();
  const norm = files.map(slash);
  for (const s of known) {
    const res = (s.sources || []).map((g) => globToRegExp(g));
    const hit = norm.filter((f) => matches(s, res, f));
    if (hit.length) chosen.set(s.suite, { suite: s.suite, files: hit });
  }
  for (const name of screens.flatMap((n) => screenSuites(known, n))) {
    if (!chosen.has(name)) chosen.set(name, { suite: name, files: [] });
  }
  // #522: a file every screen loads (e2e-suites.json `everyScreen`) takes every suite
  const wide = everyScreenFiles(root, norm);
  if (wide.length && everyScreen) {
    for (const s of known) {
      const own = chosen.get(s.suite)?.files || [];
      chosen.set(s.suite, { suite: s.suite, files: [...new Set([...own, ...wide])] });
    }
  }
  const suites = [...chosen.values()].sort((a, b) => a.suite.localeCompare(b.suite));
  return { grep: grepOf(issues, suites.map((s) => s.suite)), suites, wide };
}

/**
 * The size of each named suite: its scenarios (a Scenario Outline counts once, as the inventory does)
 * and, when a whole run left `.test-output/e2e/results.json`, its time in ms (else null).
 */
function suiteSizes(root, names) {
  const wanted = readSuites(root).filter((s) => names.includes(s.suite));
  const out = Object.fromEntries(wanted.map((s) => [s.suite, { scenarios: 0, ms: null }]));
  if (!wanted.length) return out;
  for (const f of featureFiles(root)) {
    const own = suitesOfFile(wanted, f);
    if (!own.length) continue;
    let n = 0;
    try { n = parseFeature(fs.readFileSync(path.join(root, f), 'utf8')).length; } catch { n = 0; }
    for (const s of own) out[s.suite].scenarios += n;
  }
  if (fs.existsSync(path.join(root, RESULTS))) {
    try {
      const times = inventory({ root }).times?.suites || {};
      for (const s of wanted) {
        const t = times[`${s.front}/${s.suite}`];
        if (t) out[s.suite].ms = t.durationMs;
      }
    } catch { /* the times are informative: a broken results.json leaves them out */ }
  }
  return out;
}

// " — 37 scenarios, 4.2 min" (the time once measured)
function sizeText(size) {
  if (!size) return '';
  const time = size.ms == null ? 'time not measured yet' : `${(size.ms / 60000).toFixed(1)} min`;
  return ` — ${size.scenarios} scenarios, ${time}`;
}

/**
 * The log's lines: the suites chosen and why (the matching files) with their size, or smoke only; a change
 * every screen loads (`wide`, #522): one line naming those files and the size of the whole selection.
 */
function suiteLines(suites, sizes = {}, wide = []) {
  if (wide.length) {
    const known = suites.map((s) => sizes[s.suite]).filter(Boolean);
    const total = known.length ? ` — ${known.reduce((n, s) => n + s.scenarios, 0)} scenarios` : '';
    return [`E2E: every suite (${suites.length}): ${wide.join(', ')} reach every screen (e2e-suites.json "everyScreen")${total}`];
  }
  if (!suites.length) return ['E2E: smoke only (no suite matched the changed files)'];
  return suites.map((s) => `E2E: suite @screen-${s.suite}${s.files.length ? ` (${s.files.join(', ')})` : ' (--screens)'}${sizeText(sizes[s.suite])}`);
}

// the screen modules of the map: [[name, module]] at or above screen_layer with suites
function screenModules(map) {
  return Object.entries(map.modules).filter(([, m]) => m.layer >= map.screen_layer && (m.suites || []).length);
}

/** The suites (names) of the screen module that holds each file, sorted; [] without a map or a screen module. */
function moduleSuites(root, files = []) {
  const map = frontModules(root);
  if (!map) return [];
  const out = new Set();
  for (const f of files) {
    for (const [name, m] of screenModules(map)) {
      if (frontModulesOf(map, f).includes(name)) for (const s of m.suites) out.add(s.split('/').slice(1).join('/'));
    }
  }
  return [...out].sort();
}

function checkScreenModules(root) {
  const map = frontModules(root);
  if (!map || !fs.existsSync(path.join(root, 'e2e-suites.json'))) return [];
  const known = readSuites(root);
  const sourcesOf = (id) => known.filter((s) => `${s.front}/${s.suite}` === id).flatMap((s) => (s.sources || []).map((g) => globToRegExp(g)));
  const files = frontSourceFiles(root);
  const out = [];
  const named = new Set(Object.values(map.modules).flatMap((m) => m.suites || []));
  for (const [name, m] of screenModules(map)) {
    const res = m.suites.flatMap(sourcesOf);
    const own = files.filter((f) => frontModulesOf(map, f)[0] === name);
    for (const f of own) {
      if (!res.some((re) => re.test(f))) out.push({ file: f, message: `${f}: is a file of the module ${name} but in no \`sources\` of its suites (${m.suites.join(', ')}): a change to it would not run its E2E suite; add it to the suite's sources in e2e-suites.json, or move it to another module` });
    }
    for (const id of m.suites) {
      const suiteRes = sourcesOf(id);
      if (suiteRes.length && !own.some((f) => suiteRes.some((re) => re.test(f)))) out.push({ file: 'e2e-suites.json', message: `e2e-suites.json: the suite ${id} of the module ${name} has no file of the module in its sources: fix the suite's sources or the module's files in fronts/modules.json` });
    }
  }
  for (const s of known) {
    const id = `${s.front}/${s.suite}`;
    if (s.front !== 'shell' || s.suite !== 'exploratory') {
      if (!named.has(id)) out.push({ file: 'e2e-suites.json', message: `e2e-suites.json: the suite ${id} is in the \`suites\` of no module of fronts/modules.json: a suite is a screen module (#248)` });
    }
  }
  return out;
}

/** The files the branch changed since `base`, repository-relative with forward slashes. */
const changedFiles = (base, root) => changedSince(root, base);

module.exports = {
  changedFiles,
  checkScreenModules,
  grepOf,
  moduleSuites,
  screenSuites,
  selectE2e,
  suiteLines,
  suiteSizes,
};
