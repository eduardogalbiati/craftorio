// #735: a project's run defaults, what a run's inputs take before the workflow's own defaults, and
// the precedence that resolves them. The run dialog (packages/ui-kit/workflow-inputs.js, through
// projects:inputHints' `runDefaults`), the Backlog's queue and the Roadmap (packages/engine/domains/
// backlog/backlog.js runInputs) and scripts/run.js all use it.
// - projectRunDefaults({ project, profile }): built from, in order, the project's own overrides
//   (`project.runDefaults`, edited on the project page), the new-project wizard's picks (#729,
//   `project.workflows[].variant`: local-* / remote-* / fork-*), the ways-of-working profile (#630,
//   may be null) and the facts read from the project's files (projectFacts): mode, test_order and
//   ci (#184: the CI kind its CI files say, engine/ci-triggers.js ciKindOf, else the profile's; the
//   bundled workflows open the PR with no CI wait when it is not pr+release),
//   variant (#785: the wizard's pick, `*-code` is code_first, `*-e2e` e2e_first), language (#785:
//   every detected one, comma-separated), base_branch (#581: the profile's baseBranch, the branch work enters,
//   develop in Git Flow; else the repository's default branch), test_command (#581: never `python -m pytest`
//   guessed for a folder with no test file, testCommandOf; #575: every command of the root, else of each subfolder,
//   joined in one line that the suite step runs one by one), check_command, check_commands (#50: no workflow input, what the check runs without a
//   check_command: the `check` script, else the linter and type checker found in the folder) and
//   check_rewrites (those it does not run because they rewrite files: { name, why }), e2e_tests, e2e_command,
//   e2e_selection (#571: always `full`, the whole suite; `changed` / `smoke` and suite_scope's `module` /
//   `affected` only from a saved setting, never from a map file found in the project), ui_folders, screenshots, steps_folders and
//   the project's kind (backend / frontend / full-stack; #84: docs, no code; #141: npm workspaces' package.json
//   read too, a desktop shell (electron, tauri, nw) or a main/bin entry starting a Node http server is a server). No Node assumption: an `npm …` command only
//   when the project's package.json has that script; no E2E unless an E2E suite was found (and the
//   profile does not say unit tests only). A backend project gets no UI default: ui_folders [],
//   screenshots off, e2e_tests off, steps_folders []. #80: pages at the root give the UI folder './'
//   (the `ui_files` filter reads it as the root-level files); only folders the project has are listed.
//   #57: an empty project (a README and dotfiles, what "Create new project" makes) has kind null, undecided:
//   screenshots stay on with no UI folder, so a first change with UI files gets its screenshots and review.
// - resolveRunInputs({ typed, roadmap, project, workflow }) → { values, sources }: per input of the
//   workflow, what the owner typed (the dialog, the CLI's --input) > the roadmap / queue item's saved
//   inputs > the project's run defaults > the workflow's default; `sources[key]` says which one.
//   #785: a blank string saved on an item (old items carry them) counts as not saved.
//   A project value outside the input's enum, or for an input the workflow lacks, is left out;
//   release.yaml's own names take theirs (unit_command ← test_command, e2e_suite ← e2e_tests).
//   The rule lives in packages/shared/run-inputs.js, shared with the screens; re-exported here.
// - #267 resolveProjectInputs({ workflow, kind, repository, detected, project, run }) → { values, origins }:
//   the `project: true` inputs (Settings › Workflow parameters): the run > this project's `workflowInputs[kind]`
//   > the repository's kinds > the detected run defaults > the workflow; the rule lives in run-inputs.js too.
//   #573: push_after_merge is one choice for the whole project: every workflow that can push reads
//   the value saved under Feature (a value saved for Feature before #573 is kept), else the
//   workflow's default "no" (the local merge is not pushed).
// - testsKindOf(folder, files?) → { tests: unit+e2e | unit | none, testCommand, e2eCommand, files } (#844, #599):
//   the kind of tests the Ways of working analysis and the import's tests reading both tell.
// - savedProfile(root, projectId): the last ways-of-working analysis' profile (the seed's model
//   answer under <workspace>/architecture), or null.
// Where each input's project value comes from: docs/readme/040-workflows.md (Project run defaults).

const fs = require('fs');
const path = require('path');
const oracleSeeds = require('../oracle/oracle-seeds');
const { checkCommand, checkCommands } = require('../../engine/check-step');
const { foundChecks } = require('../../engine/check-tools');
const { workspaceFolders } = require('./npm-workspaces');
const { detectTestCommands, isGuessedPytest, joinTestCommands } = require('../../engine/test-commands'); // #575
const { hasTestFiles } = require('../../engine/test-paths');
const { ciKindOf } = require('../../engine/ci-triggers');
const {
  NON_UI_DIRS,
  UI_FILE,
} = require('../../engine/test-ids');
const { detectLanguage, listBranches } = require('./project-inputs');
const {
  modeOfPicks,
  modeOfVariant,
  variantTestOrder,
} = require('@craftorio/shared/default-workflow');
const { PROFILE, PROJECT_KINDS: KINDS } = require('@craftorio/shared/onboarding-model');
const {
  resolveProjectInputs,
  resolveRunInputs,
  withAliases,
} = require('@craftorio/shared/run-inputs');

// #738: local, remote and fork (Fork + PR), the profile's modes
const MODES = PROFILE.mode;
const WAYS_OF_WORKING = 'ways-of-working';

// what the project page may override (`project.runDefaults`); #805 base_behind is no run input: what a
// roadmap does when a local base is behind origin (service/areas/roadmap.js); #571 e2e_selection and
// suite_scope: a selection the project saved; #614 tests_where: where the tests run (local, or ci)
const OVERRIDABLE = ['base_behind', 'base_branch', 'check_command', 'e2e_command', 'e2e_selection', 'e2e_tests', 'mode', 'screenshots', 'steps_folders', 'suite_scope', 'test_command', 'tests_where', 'ui_folders'];

const WEB_DEPS = ['@angular/core', '@sveltejs/kit', 'next', 'nuxt', 'preact', 'react', 'react-dom', 'solid-js', 'svelte', 'vue'];
const SERVER_DEPS = ['@hapi/hapi', '@nestjs/core', 'express', 'fastify', 'hono', 'koa', 'next', 'nuxt'];
const E2E_CONFIGS = ['cypress.config.js', 'cypress.config.ts', 'playwright.config.js', 'playwright.config.ts', 'playwright.config.mjs'];
// folders that hold several apps: the UI folder is one level deeper (apps/web/)
const CONTAINERS = new Set(['apps', 'packages', 'services']);
const STEPS_FOLDERS = ['features/steps', 'e2e/steps', 'tests/e2e/steps'];
const MAX_DEPTH = 4;

const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const exists = (folder, rel) => { try { return fs.existsSync(path.join(folder, rel)); } catch { return false; } };

/** #218: whether the project maps its screens to E2E suites (e2e-suites.json): its E2E command knows --changed / --all-lanes. */
const hasE2eSuites = (folder) => !!folder && exists(folder, 'e2e-suites.json');
const readText = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } };

// #141: desktop shells: their main process is the project's server side
const DESKTOP_DEPS = [
  '@tauri-apps/api',
  'electron',
  'nw',
];
// #141: an entry file that starts a Node http server: a createServer call and the http / https module
const CREATE_SERVER = /\bcreateServer\s*\(/;
const HTTP_MODULE = /['"](?:node:)?https?['"]/;

// #141: an entry file larger than this is not read (a bundle, not a hand-written server entry)
const MAX_ENTRY_BYTES = 512 * 1024;
// #141: how Node resolves an entry without its extension or naming a folder (`"main": "server"`, `"main": "lib"`)
const ENTRY_CANDIDATES = ['', '.js', '.cjs', '.mjs', '/index.js', '/index.cjs', '/index.mjs'];

// #141: the text of a package's entry (`main` / `bin`), resolved as Node does (ENTRY_CANDIDATES); '' when it
// leaves the package's folder, is no regular file or is larger than MAX_ENTRY_BYTES (a FIFO or a device would
// block the synchronous read)
function entryText(dir, entry) {
  for (const suffix of ENTRY_CANDIDATES) {
    const file = path.resolve(dir, entry + suffix);
    const rel = path.relative(dir, file);
    if (rel.startsWith('..') || path.isAbsolute(rel)) return '';
    let stat;
    try { stat = fs.statSync(file); } catch { continue; }
    if (stat.isFile()) return stat.size > MAX_ENTRY_BYTES ? '' : readText(file);
  }
  return '';
}

// #141: whether a package's `main` or `bin` entry starts a Node http server: a static read of the entry file
// only (never required nor run, its own requires not followed)
function startsHttpServer(dir, pkg) {
  const bin = typeof pkg?.bin === 'string' ? [pkg.bin] : Object.values(pkg?.bin && typeof pkg.bin === 'object' ? pkg.bin : {});
  return [pkg?.main, ...bin].filter((e) => typeof e === 'string' && e).some((entry) => {
    const text = entryText(dir, entry);
    return CREATE_SERVER.test(text) && HTTP_MODULE.test(text);
  });
}

/** #630: the package.json script that runs the E2E suite (e2e, test:e2e...), as `npm run <name>`, or null. */
function detectE2eCommand(folder) {
  const scripts = readJson(path.join(folder || '', 'package.json'))?.scripts || {};
  const name = Object.keys(scripts).find((s) => /(^|:)e2e$/.test(s));
  return name ? `npm run ${name}` : null;
}

// the folders holding the project's UI files (pages, components), e.g. ['web/'], ['apps/desktop/'];
// #80: pages at the repository root (index.html) give the root folder './' (its root-level files)
function uiFolders(folder) {
  const found = new Set();
  const walk = (rel, depth) => {
    let entries;
    try { entries = fs.readdirSync(path.join(folder, rel), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const child = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!NON_UI_DIRS.has(e.name) && !e.name.startsWith('.') && depth < MAX_DEPTH) walk(child, depth + 1);
      } else if (!rel && UI_FILE.test(e.name)) {
        found.add('./');
      } else if (UI_FILE.test(e.name)) {
        const parts = rel.split('/');
        found.add(`${(CONTAINERS.has(parts[0]) && parts[1] ? parts.slice(0, 2) : parts.slice(0, 1)).join('/')}/`);
      }
    }
  };
  walk('', 0);
  return [...found].sort();
}

// #84: a document, not code: text and markup documents, images, and the extensionless files a repository keeps
// next to them, upper-case only (LICENSE, README, NOTICE…: Makefile, Dockerfile and scripts are code); dotfiles
// (.gitignore, .editorconfig) are neither
const DOC_EXTENSION = /\.(md|markdown|mdx|txt|rst|adoc|asciidoc|org|pdf|png|jpe?g|gif|svg|webp|ico)$/i;
const DOC_NAME = /^[A-Z][A-Z0-9_-]*$/;
const isDocFile = (/** @type {string} */ name) => DOC_EXTENSION.test(name) || DOC_NAME.test(name);

// #84: whether the folder holds a file other than documents (isDocFile) or dotfiles, up to MAX_DEPTH (the
// dependencies and dot folders aside)
function hasCode(folder) {
  const walk = (rel, depth) => {
    let entries;
    try { entries = fs.readdirSync(path.join(folder, rel), { withFileTypes: true }); } catch { return false; }
    return entries.some((e) => {
      if (e.name.startsWith('.')) return false;
      if (e.isDirectory()) return e.name !== 'node_modules' && depth < MAX_DEPTH && walk(rel ? `${rel}/${e.name}` : e.name, depth + 1);
      return !isDocFile(e.name);
    });
  };
  return walk('', 0);
}

// #57: a new project's folder: nothing but a README (any case, any extension) and dotfiles at its root
// ("Create new project" makes README.md and .gitignore); its kind is not decided by its files yet
const README = /^readme(\.[^.]+)?$/i;
function isEmptyProject(folder) {
  let entries;
  try { entries = fs.readdirSync(folder, { withFileTypes: true }); } catch { return false; }
  return entries.every((e) => e.name.startsWith('.') || (e.isFile() && README.test(e.name)));
}

/**
 * What the project's files tell for its runs: { node, webFramework, server, uiFolders, e2eCommand,
 * e2eSuite, stepsFolders, kind }. #84: kind docs when it holds no code (documents only). #57: kind null
 * (undecided) for an empty project (isEmptyProject): its first change decides whether it has screens.
 * #141: server and webFramework read the npm workspaces' package.json too; a desktop shell (DESKTOP_DEPS) and a
 * `main` / `bin` entry that starts a Node http server (startsHttpServer, a static read) make a server.
 */
function projectFacts(folder) {
  if (!folder || !isDir(folder)) return { node: false, webFramework: false, server: false, uiFolders: [], e2eCommand: null, e2eSuite: false, stepsFolders: [], kind: 'backend' };
  const pkg = readJson(path.join(folder, 'package.json'));
  // #141: the root and its npm workspaces, their dependencies read as if they were the root's
  // (the workspaces' globs expanded tolerantly: one npm-workspaces cannot expand leaves the others read)
  const workspaces = (workspaceFolders(folder, pkg)?.dirs || []).map((rel) => path.join(folder, rel));
  const packages = [{ dir: folder, json: pkg }, ...workspaces.map((dir) => ({ dir, json: readJson(path.join(dir, 'package.json')) }))].filter((p) => p.json);
  const deps = packages.flatMap((p) => Object.keys({ ...p.json.dependencies, ...p.json.devDependencies }));
  const webFramework = deps.some((d) => WEB_DEPS.includes(d));
  // another toolchain than Node (Cargo, Go, Maven...) is a service; so is a Node server framework, a desktop
  // shell (#141) and a `main` / `bin` entry that starts a Node http server (#141)
  const otherToolchain = String(detectLanguage(folder) || '').split(',').some((l) => l && l !== 'js');
  const server = otherToolchain || deps.some((d) => SERVER_DEPS.includes(d) || DESKTOP_DEPS.includes(d))
    || packages.some((p) => startsHttpServer(p.dir, p.json)) || ['server', 'api'].some((d) => isDir(path.join(folder, d)));
  const ui = uiFolders(folder);
  const e2eCommand = detectE2eCommand(folder);
  const e2eSuite = !!e2eCommand || E2E_CONFIGS.some((f) => exists(folder, f));
  const hasUi = webFramework || ui.length > 0;
  const noCode = !hasUi && !pkg && !server && !hasCode(folder);
  const kind = hasUi ? (server ? 'full-stack' : 'frontend') : noCode && isEmptyProject(folder) ? null : noCode ? 'docs' : 'backend';
  return { node: !!pkg, webFramework, server, uiFolders: ui, e2eCommand, e2eSuite, stepsFolders: STEPS_FOLDERS.filter((f) => isDir(path.join(folder, f))), kind };
}

// #729: the mode the wizard picked for the project's workflows (variant local-* / remote-* / fork-*, #738), or null
const wizardMode = (project) => modeOfPicks(project?.workflows);

// #785: the wizard's variant for the project's workflows (`fork-code`...), the first of the local /
// remote / fork ones, else the first given, or null
function wizardVariant(project) {
  const variants = (project?.workflows || []).map((w) => String(w?.variant || '')).filter(Boolean);
  return variants.find(modeOfVariant) || variants[0] || null;
}

const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

// #184: the CI files read now (a change on the base is seen by the next run), else the Ways of working profile's;
// null: the workflow's default (pr+release: wait for the PR's checks)
function ciDefault(folder, profile, base) {
  const found = folder ? ciKindOf(folder, { base }) : 'none';
  if (found !== 'none') return found;
  return PROFILE.ci.includes(profile.ci) ? profile.ci : null;
}

/** The project's run defaults (see the header); every key always present. */
async function projectRunDefaults({ project, profile = null } = {}) {
  const folder = project?.folder || null;
  const { defaultBranch } = folder && isDir(folder) ? await listBranches(folder) : { defaultBranch: null };
  return runDefaultsWith({ project, profile, defaultBranch });
}

// The E2E run defaults: off (no command) or the project's command; #571: the whole suite, with or
// without an e2e-suites.json: a map found in the project never turns a selection on (a saved setting does)
function e2eDefaults(suite, off) {
  return {
    e2e_tests: off ? 'off' : 'write_and_run',
    e2e_command: off ? '' : suite,
    e2e_selection: 'full',
  };
}

// #581: the folder's file paths (relative, '/'), up to MAX_DEPTH, the dependencies and dot folders aside: what a
// folder with no repository has, git ls-files' stand-in
function folderFiles(folder) {
  const out = [];
  const walk = (rel, depth) => {
    let entries;
    try { entries = fs.readdirSync(path.join(folder, rel), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      const child = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (depth < MAX_DEPTH) walk(child, depth + 1); } else out.push(child);
    }
  };
  if (folder) walk('', 0);
  return out;
}

/**
 * #581 The project's test command from its files, never `python -m pytest` guessed for a folder with no test file;
 * `files`: git ls-files' text or a list (read from the folder when null), or null. #575: every command found (the
 * root's, else each subfolder's) joined in one line (joinTestCommands), the guess checked per folder; null for none.
 */
function testCommandOf(folder, files = null) {
  const entries = detectTestCommands(folder);
  if (!entries.some((e) => isGuessedPytest(e.command))) return joinTestCommands(entries) || null;
  const listed = files ?? folderFiles(folder);
  const all = Array.isArray(listed) ? listed : String(listed || '').split(/\r?\n/).filter(Boolean);
  const inFolder = (f) => all.filter((p) => p.startsWith(`${f}/`)).map((p) => p.slice(f.length + 1));
  const kept = entries.filter((e) => !isGuessedPytest(e.command) || hasTestFiles(e.folder === '.' ? listed : inFolder(e.folder)));
  return joinTestCommands(kept) || null;
}

/**
 * #844 / #599 The project's kind of tests → { tests: unit+e2e | unit | none, testCommand, e2eCommand, files }: no test
 * command and no test file is no tests, never an invented unit style; `files` as testCommandOf's (the folder's own
 * when null, returned as read).
 */
function testsKindOf(folder, files = null) {
  const listed = files ?? folderFiles(folder);
  const e2eCommand = detectE2eCommand(folder);
  const testCommand = testCommandOf(folder, listed);
  const none = !testCommand && !e2eCommand && !hasTestFiles(listed);
  return { tests: e2eCommand ? 'unit+e2e' : none ? 'none' : 'unit', testCommand, e2eCommand, files: listed };
}

/** projectRunDefaults with the repository's default branch already read (null: none); synchronous (scripts/run.js). */
function runDefaultsWith({ project, profile = null, defaultBranch = null } = {}) {
  const folder = project?.folder || null;
  const facts = projectFacts(folder);
  const p = profile || {};
  const kind = [project?.kind, p.kind].find((k) => KINDS.includes(k)) || facts.kind;
  const mode = wizardMode(project) || (MODES.includes(p.mode) ? p.mode : null);
  const suite = str(p.e2eCommand) || facts.e2eCommand;
  // #84: a docs project has no UI either; #57: an undecided one (null, an empty project) keeps screenshots on, no
  // UI folder yet: the feature workflow's UI steps follow the UI files of the developer's change
  const noUi = kind === 'backend' || kind === 'docs';
  const variant = wizardVariant(project);
  // #581: the branch work enters (the profile's, develop in Git Flow), else the repository's default branch
  const base = str(p.baseBranch) || defaultBranch;
  const defaults = {
    kind,
    // #579: the CI's triggers read for the branch the project works on (its saved Base branch first)
    ci: ciDefault(folder, p, str(project?.runDefaults?.base_branch) || base),
    variant,
    mode,
    test_order: variantTestOrder(variant),
    language: folder ? detectLanguage(folder) : null,
    base_branch: base,
    test_command: str(p.testCommand) || testCommandOf(folder) || '',
    check_command: str(p.checkCommand) || checkCommand(folder) || '',
    check_commands: checkCommands(folder),
    check_rewrites: checkCommand(folder) ? [] : foundChecks(folder).rewrites,
    ...e2eDefaults(suite, noUi || !suite || p.tests === 'unit'),
    ui_folders: noUi ? [] : facts.uiFolders,
    screenshots: noUi ? 'off' : 'changed',
    steps_folders: noUi ? [] : facts.stepsFolders,
  };
  const own = project?.runDefaults || {};
  for (const k of OVERRIDABLE) if (own[k] !== undefined && own[k] !== null) defaults[k] = own[k];
  return defaults;
}

// #581: the profile fields only git answers (workflow-interview.js GIT_ONLY), kept in the saved run's run.json as `git`
const GIT_PROFILE = ['baseBranch', 'releaseBranch'];

/** The profile of the project's last ways-of-working analysis, or null; #581: git's branch fields over the model's. */
function savedProfile(root, projectId) {
  try {
    const last = oracleSeeds.listSeedRuns(root, projectId, WAYS_OF_WORKING)[0];
    const saved = last && oracleSeeds.readSeedRun(root, projectId, WAYS_OF_WORKING, last.date);
    const profile = saved?.model?.profile;
    const fromGit = Object.fromEntries(GIT_PROFILE.filter((k) => saved?.git && k in saved.git).map((k) => [k, saved.git[k]]));
    const model = profile && typeof profile === 'object' ? profile : null;
    return model || Object.keys(fromGit).length ? { ...(model || {}), ...fromGit } : null;
  } catch { return null; }
}

module.exports = {
  detectE2eCommand,
  folderFiles,
  GIT_PROFILE,
  hasE2eSuites,
  KINDS,
  OVERRIDABLE,
  projectFacts,
  projectRunDefaults,
  resolveProjectInputs,
  resolveRunInputs,
  runDefaultsWith,
  savedProfile,
  testCommandOf,
  testsKindOf,
  WAYS_OF_WORKING,
  withAliases,
};
