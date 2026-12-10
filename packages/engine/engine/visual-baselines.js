// The visual baselines an issue's E2E scenarios use and the repository lacks (#696). A new @visual
// scenario carries its baseline before the review: the `type: visual_baselines` step
// (run/machine-steps.js runVisualBaselinesStep; sdlc-test.yaml's baselines; no development workflow
// runs it after develop since #306) sends the run back to develop with the file and the update command, like the test id
// check (test-ids.js, #246):
//   - the scenarios are those tagged @issue-<n> (on the scenario or its Feature) in every .feature
//     file of the repository (node_modules and .git skipped);
//   - a screenshot name is a quoted "….png" in a step's text (a Scenario Outline's <placeholders>
//     expanded from its Examples), or the static `toHaveScreenshot('….png')` of the step definition
//     whose text the step matches ({string}, {int}, {word}… as wildcards);
//   - its baseline is features/__screenshots__/<name>-<platform>.png (playwright.config.js'
//     snapshotPathTemplate `{arg}-{platform}{ext}`), one per platform;
//   - the update command's --grep is a regex: the tag is anchored (`@issue-<n>(?![0-9])`, quoted) so
//     @issue-83 never selects @issue-835 (#93).
// #571: featureScenarioCount, the scenarios of every .feature file (a selected E2E round's "N of M");
//   selectionScenarioTotal, that M for a round's scenario_selection (null when it runs them all).

const fs = require('fs');
const path = require('path');
const { DEFAULT_STEPS, listFiles, stepFiles } = require('./test-ids');

const SCREENSHOTS_DIR = 'features/__screenshots__';
const STEP_KEYWORDS = /^(?:Given|When|Then|And|But|\*)\s+(.*)$/;
const SCENARIO = /^(?:Scenario|Scenario Outline|Scenario Template|Example):\s*(.*)$/;

const updateCommand = (issue) => `npm run test:e2e:update -- --grep "@issue-${issue}(?![0-9])"`;
const pngNames = (text) => [...String(text).matchAll(/"([^"$`]+?\.png)"/g)].map((m) => m[1]);

// The scenarios of a .feature text: { name, tags, steps, examples: [{ <column>: value }] }; the
// Feature's tags are part of each scenario's tags.
function parseFeature(text) {
  const scenarios = [];
  let featureTags = [];
  let pending = [];
  let current = null;
  let header = null; // the Examples table's columns, once its first row is read
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('@')) { pending.push(...line.split(/\s+/).filter((x) => x.startsWith('@'))); continue; }
    let m;
    if (/^Feature:/.test(line)) { featureTags = pending; pending = []; current = null; continue; }
    if ((m = SCENARIO.exec(line))) {
      current = { name: m[1].trim(), tags: [...featureTags, ...pending], steps: [], examples: [] };
      scenarios.push(current);
      pending = [];
      header = null;
      continue;
    }
    if (/^(?:Background|Rule):/.test(line)) { current = null; pending = []; continue; }
    if (/^(?:Examples|Scenarios):/.test(line)) { pending = []; header = null; continue; }
    if (!current) continue;
    if (line.startsWith('|')) {
      const cells = line.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      if (!header) header = cells;
      else current.examples.push(Object.fromEntries(header.map((h, i) => [h, cells[i] ?? ''])));
      continue;
    }
    if ((m = STEP_KEYWORDS.exec(line))) current.steps.push(m[1]);
  }
  return scenarios;
}

// A scenario's step texts, once per Examples row (placeholders filled in), or as written.
function expandedSteps(scenario) {
  if (!scenario.examples.length) return scenario.steps;
  return scenario.examples.flatMap((row) => scenario.steps.map((s) => s.replace(/<([^<>]+)>/g, (all, key) => (key in row ? row[key] : all))));
}

// A Cucumber expression as a RegExp over a step's text.
function expressionRegExp(expr) {
  const escaped = String(expr).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const wild = escaped
    .replace(/\\\{string\\\}/g, '(?:"[^"]*"|\'[^\']*\')')
    .replace(/\\\{int\\\}/g, '-?\\d+')
    .replace(/\\\{float\\\}/g, '-?[\\d.]+')
    .replace(/\\\{word\\\}/g, '\\S+')
    .replace(/\\\{[^}]*\\\}/g, '.*');
  return new RegExp(`^${wild}$`);
}

// The step definitions with a static `toHaveScreenshot('….png')`: [{ match: RegExp, names }].
function screenshotDefinitions(root, steps) {
  const defs = [];
  for (const file of stepFiles(root, { steps })) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    const starts = [...source.matchAll(/\b(?:Given|When|Then|Step)\(\s*(['"])((?:\\.|(?!\1).)*)\1/g)];
    starts.forEach((s, i) => {
      const body = source.slice(s.index, i + 1 < starts.length ? starts[i + 1].index : source.length);
      const names = [...body.matchAll(/toHaveScreenshot\(\s*(['"])([^'"$`]+?\.png)\1/g)].map((m) => m[2]);
      if (names.length) defs.push({ match: expressionRegExp(s[2].replace(/\\(.)/g, '$1')), names });
    });
  }
  return defs;
}

// One `{ name, file, feature, scenario, command }` per screenshot name the scenarios of `issues` use
// without a baseline for `platform`, each baseline file once, in the order of the .feature files.
function missingBaselines(root, { issues = [], platform = process.platform, steps = DEFAULT_STEPS } = {}) {
  const wanted = [].concat(issues).map((n) => String(n).replace(/^#/, '')).filter(Boolean);
  if (!wanted.length) return [];
  let defs = null;
  const seen = new Set();
  const out = [];
  for (const feature of listFiles(root, '', ['.feature'])) {
    for (const scenario of parseFeature(fs.readFileSync(path.join(root, feature), 'utf8'))) {
      // a quarantined scenario does not run by default, so it needs no baseline yet (#217's guard: "out of quarantine")
      if (scenario.tags.includes('@quarantine')) continue;
      const issue = wanted.find((n) => scenario.tags.includes(`@issue-${n}`));
      if (!issue) continue;
      const names = [];
      for (const text of expandedSteps(scenario)) {
        names.push(...pngNames(text));
        defs ??= screenshotDefinitions(root, steps);
        for (const d of defs) if (d.match.test(text)) names.push(...d.names);
      }
      for (const name of names) {
        const file = `${SCREENSHOTS_DIR}/${name.replace(/\.png$/i, '')}-${platform}.png`;
        if (seen.has(file)) continue;
        seen.add(file);
        if (!fs.existsSync(path.join(root, file))) out.push({ name, file, feature, scenario: scenario.name, command: updateCommand(issue) });
      }
    }
  }
  return out;
}

// #571: how many scenarios the repository's .feature files hold (an Outline counts once per Examples
// row; @quarantine out, it does not run by default), the M of a selected E2E round's "N of M
// scenarios"; null when it has no .feature file (the total is unknown: plain Playwright specs).
function featureScenarioCount(root) {
  const features = root ? listFiles(root, '', ['.feature']) : [];
  if (!features.length) return null;
  let total = 0;
  for (const feature of features) {
    let text;
    try { text = fs.readFileSync(path.join(root, feature), 'utf8'); } catch { continue; }
    for (const s of parseFeature(text)) if (!s.tags.includes('@quarantine')) total += Math.max(1, s.examples.length);
  }
  return total;
}

// #571: the scenarioTotal of an E2E round whose `scenario_selection` renders to `selection`: null
// when it runs the whole suite (empty or `full`), else the project's scenario count (-1 unknown).
function selectionScenarioTotal(selection, root) {
  const picked = String(selection || '').trim();
  return picked && picked !== 'full' ? featureScenarioCount(root) ?? -1 : null;
}

// One Markdown line per missing baseline, for a prompt: "- `file` (feature: scenario): run `command`".
function missingBaselineLines(missing) {
  return (missing || []).map((m) => `- \`${m.file}\` (${m.feature}: ${m.scenario}): run \`${m.command}\``).join('\n');
}

// The E2E step's side (suite-step.js runSuite): Playwright fails a `toHaveScreenshot` without a
// baseline with "A snapshot doesn't exist at <path>, writing actual." and writes it (its default
// updateSnapshots: 'missing' never rewrites an existing one). Those are not failures:
// → { failures (the others), generated: [{ test, file, baseline }] }; `toFile` makes the path relative.
const MISSING_SNAPSHOT = /A snapshot doesn't exist at (.+?), writing actual/;
function splitMissingBaselines(failures, toFile = (p) => p) {
  const generated = [];
  const rest = [];
  for (const f of failures) {
    const m = MISSING_SNAPSHOT.exec(String(f.error || ''));
    if (m) generated.push({ test: f.test, file: f.file, baseline: toFile(m[1]).replace(/\\/g, '/') });
    else rest.push(f);
  }
  return { failures: rest, generated };
}

// The suite message's note and lines for the generated baselines ('' / [] when none).
const generatedNote = (generated) => (generated?.length
  ? ` (${generated.length} missing baseline${generated.length === 1 ? '' : 's'} generated, not counted: the UI review compares them with the issue's mockups)` : '');
const generatedLines = (generated) => (generated?.length
  ? ['New baselines (generated; compare with the issue\'s mockups in the UI review):', ...generated.map((b) => `- ${b.baseline} (${b.test})`)] : []);

module.exports = {
  expandedSteps,
  featureScenarioCount,
  generatedLines,
  generatedNote,
  missingBaselineLines,
  missingBaselines,
  parseFeature,
  SCREENSHOTS_DIR,
  selectionScenarioTotal,
  splitMissingBaselines,
};
