// The E2E suite's entry (#222; phase 3 of docs/reorganisation-study-2026-10.md): generates the
// Playwright tests from the feature files (`bddgen`) and runs them (`playwright test`), for the whole
// repository or for one front's features.
//   npm run test:e2e                              every feature: features/, packages/ui-kit/features/,
//                                                 fronts/*/features/ (playwright.config.js)
//   npm run test:e2e -- --grep @smoke             the critical journeys
//   npm run test:e2e -w fronts/analyser           one front's features (`node scripts/e2e.js --front analyser`)
//   node scripts/e2e.js --front build -- --grep @smoke
// --front <id> names a front of scripts/source-tree.js (an unknown id is an error) and is passed to
// playwright.config.js as CRAFTORIO_E2E_FRONT, which then reads only `fronts/<id>/features/`; every
// steps folder stays loaded (the fronts share the shell's steps). What follows `--` (or any other
// argument) goes to `playwright test` as is.
//   npm run test:e2e:exploratory                  the exploratory battery (#222, `--exploratory`): sets
//                                                 CRAFTORIO_E2E_EXPLORATORY=1, so playwright.config.js runs
//                                                 the @exploratory scenarios only (features/exploratory/),
//                                                 then prints the table per battery code (exploratory/report.js)
// The run's selection (#218, scripts/e2e-screens.js):
//   node scripts/e2e.js --changed main -- --grep "@issue-218(?![0-9])|@smoke"
//                                                 adds `@screen-<suite>(?![-a-z])` for each suite of
//                                                 e2e-suites.json whose sources match a file changed since
//                                                 main, and prints the suites chosen, the matching files and
//                                                 each suite's size (and time, after a whole run); a base it
//                                                 cannot read is a warning and the smoke set
//   node scripts/e2e.js --screens roadmap,backlog these suites (plus @smoke); a split suite's name
//                                                 (roadmap) stands for all its sub-suites (#221)
// The added tags join the `--grep` that follows (or make one: `<suites>|@smoke`).
//   node scripts/e2e.js --all-lanes               every lane: CRAFTORIO_E2E_SLOW=1 and CRAFTORIO_E2E_WEBGL=1
//                                                 (the @slow and @webgl scenarios, out by default; release, night);
//                                                 the @webgl lane builds the 3D bundles first (scripts/build-3d.js)
// The binaries are node_modules/.bin's, run through runShim (packages/engine/domains/machine/shell.js: a .cmd shim on Windows needs cmd.exe, #218).

'use strict';
require('@craftorio/engine/domains/workspace/legacy-env'); // MULTIAGENT_* → CRAFTORIO_* for scripts and shells written before the rename (T2b)

const fs = require('fs');
const path = require('path');
const { runShim } = require('@craftorio/engine/domains/machine/shell');
const {
  changedFiles,
  grepOf,
  screenSuites,
  selectE2e,
  suiteLines,
  suiteSizes,
} = require('./e2e-screens');
const { build: build3d } = require('./build-3d');
const { readSuites } = require('./e2e-inventory');
const { DEFAULT_RESULTS, tableOf } = require('./exploratory/report');
const { fronts } = require('./source-tree');

const ROOT = path.join(__dirname, '..');
const BIN = path.join(ROOT, 'node_modules', '.bin');
const bin = (name) => path.join(BIN, process.platform === 'win32' ? `${name}.cmd` : name);

/**
 * { front, exploratory, screens, changed, allLanes, args }: the front id of `--front <id>` (null for all,
 * '' when the id is missing), `--exploratory`, the suites of `--screens <a,b>`, the base of
 * `--changed <base>` (null without it), `--all-lanes` and what goes to playwright test.
 */
function parseArgs(argv) {
  const args = [];
  let front = null;
  let exploratory = false;
  let screens = [];
  let changed = null;
  let allLanes = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--') continue;
    if (argv[i] === '--front') { front = argv[++i] || ''; continue; }
    if (argv[i] === '--exploratory') { exploratory = true; continue; }
    if (argv[i] === '--screens') { screens = String(argv[++i] || '').split(',').map((s) => s.trim()).filter(Boolean); continue; }
    if (argv[i] === '--changed') { changed = argv[++i] || ''; continue; }
    if (argv[i] === '--all-lanes') { allLanes = true; continue; }
    args.push(argv[i]);
  }
  return { front, exploratory, screens, changed, allLanes, args };
}

// the suites' tags joined to the --grep of args (`<grep>|@screen-…`), or a new --grep with the smoke
// set (no suite matched: the smoke set only, never the whole suite)
function withSuites(args, suites) {
  const out = [...args];
  const i = out.findIndex((a) => a === '--grep' || a === '-g' || a.startsWith('--grep='));
  if (i === -1) return [...out, '--grep', grepOf([], suites)];
  if (!suites.length) return out;
  const tags = grepOf([], suites).replace(/\|@smoke$/, '');
  if (out[i].startsWith('--grep=')) out[i] = `${out[i]}|${tags}`;
  else if (i + 1 < out.length) out[i + 1] = `${out[i + 1]}|${tags}`;
  return out;
}

// --changed / --screens: the suites to add (logged with the files that matched them), or an error;
// null without either option (the args go to Playwright unchanged)
function selection({ screens, changed }) {
  if (changed === null && !screens.length) return null;
  if (changed === '') return { error: 'e2e: --changed needs a base branch or commit' };
  let files = [];
  if (changed !== null) {
    // a base the checkout cannot read (a remote run's base that exists only as origin/<base>): a warning
    // and the smoke set, never a red step with no scenario failing
    try { files = changedFiles(changed, ROOT); } catch (e) { console.log(`E2E: warning: cannot list the files changed since "${changed}" (${String(e.message).split('\n')[0]}): no screen suite added`); }
  }
  // the owner's choice (2026-12-11): a run tests the screens it touched, not every screen for a shared file
  const everyScreen = JSON.parse(fs.readFileSync(path.join(ROOT, 'e2e-suites.json'), 'utf8')).everyScreenInRuns !== false;
  const sel = selectE2e({ root: ROOT, files, screens, everyScreen });
  const known = readSuites(ROOT);
  const unknown = screens.filter((s) => !screenSuites(known, s).length);
  if (unknown.length) return { error: `e2e: --screens names no suite of e2e-suites.json: ${unknown.join(', ')}` };
  const names = sel.suites.map((s) => s.suite);
  for (const line of suiteLines(sel.suites, names.length ? suiteSizes(ROOT, names) : {}, everyScreen ? sel.wide : [])) console.log(line);
  if (!everyScreen && sel.wide.length) console.log(`E2E: ${sel.wide.join(', ')} reach every screen: the other suites run on main, in batches (e2e-suites.json "everyScreenInRuns": false)`);
  return { suites: sel.suites.map((s) => s.suite) };
}

// the exit status of one of the binaries (1 when it is killed by a signal)
const run = (name, args, env) => new Promise((resolve) => {
  runShim(bin(name), args, { cwd: ROOT, stdio: 'inherit', env }).on('exit', (code) => resolve(code ?? 1)).on('error', (e) => { console.error(`e2e: ${e.message}`); resolve(1); });
});

async function main(argv = process.argv.slice(2)) {
  const parsed = parseArgs(argv);
  const { front, exploratory, allLanes } = parsed;
  let { args } = parsed;
  const env = { ...process.env };
  const sel = selection(parsed);
  if (sel?.error) { console.error(sel.error); return 2; }
  if (sel) args = withSuites(args, sel.suites);
  // every lane (#218): the @slow and @webgl scenarios playwright.config.js leaves out by default
  if (allLanes) { env.CRAFTORIO_E2E_SLOW = '1'; env.CRAFTORIO_E2E_WEBGL = '1'; }
  if (exploratory) env.CRAFTORIO_E2E_EXPLORATORY = '1';
  else if (env.CRAFTORIO_E2E_EXPLORATORY !== '1') delete env.CRAFTORIO_E2E_EXPLORATORY;
  if (front !== null) {
    const known = fronts(ROOT).map((f) => f.id);
    if (!known.includes(front)) {
      console.error(front ? `e2e: unknown front "${front}" (fronts: ${known.join(', ') || 'none installed'})` : `e2e: --front needs a front id (fronts: ${known.join(', ') || 'none installed'})`);
      return 2;
    }
    env.CRAFTORIO_E2E_FRONT = front;
  } else delete env.CRAFTORIO_E2E_FRONT;
  // the exploratory suite prints its table per battery code (scripts/exploratory/report.js) after
  // Playwright, so the release step's log and its fix prompt carry it; an earlier report never stands in
  if (exploratory) fs.rmSync(DEFAULT_RESULTS, { force: true });
  // the @webgl scenarios (the run's 3D view, the project city) load generated/*.js, which only npm's prepare /
  // prestart / prebuild hooks build: a worktree whose node_modules came without install scripts (a run's shared
  // dependency cache) has none, so the lane builds them from the current sources first (about a second each)
  if (env.CRAFTORIO_E2E_WEBGL === '1') {
    try { await build3d(); } catch (e) { console.error(`e2e: the 3D bundles could not be built: ${e.message}`); return 1; }
  }
  const gen = await run('bddgen', [], env);
  if (gen !== 0) return gen;
  const code = await run('playwright', ['test', ...args], env);
  if (exploratory) console.log(tableOf() || `e2e: no report at ${DEFAULT_RESULTS}: no table per code`);
  return code;
}

if (require.main === module) main().then((code) => process.exit(code));

module.exports = {
  parseArgs,
  withSuites,
};
