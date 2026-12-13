// @ts-check
// A Node project's dependency install and whether it ran (#773), one rule for every reader:
// - CACHE: the install of each package manager the dependency cache (deps-cache.js) serves, and the file it writes at
//   the end of an install in node_modules (its sentinel);
// - installArgs(d, ignoreScripts): an install's args with `--ignore-scripts` under the project's setting (#472);
// - dependencyInstallCommand(manager, { lockfile, ignoreScripts }): the command that installs a folder's dependencies,
//   the cache's own with a lockfile, `<manager> install` without one (the onboarding's offer, the import's list of
//   missing tools, rule_check's message);
// - depsInstalled(has, manager): whether that manager installed them;
// - missingDeps(dir) (#30, rule_check: a cached manager's lockfile) and missingPackageDeps(dir) (#773, the onboarding:
//   any package.json, with or without a lockfile): a folder whose dependencies were never installed.
// deps-cache.js re-exports them.

const fs = require('fs');
const path = require('path');
const { lockfileOf } = require('@craftorio/shared/project-toolchains.cjs');

/** @type {Record<string, { args: string[], sentinel: string }>} */
const CACHE = {
  npm: { args: ['ci', '--no-audit', '--no-fund'], sentinel: '.package-lock.json' },
  pnpm: { args: ['install', '--frozen-lockfile'], sentinel: '.modules.yaml' },
  yarn: { args: ['install', '--frozen-lockfile'], sentinel: '.yarn-integrity' },
};
// bun's install by its lockfile (bun is not cached: not in CACHE)
const BUN = { args: ['install', '--frozen-lockfile'] };

/**
 * The install's args (deps-cache.js `detect`'s): with `--ignore-scripts` under the project's setting (#472), on by
 * default since #166 (ensureDeps' ignoreScripts; `false` is the project's explicit opt-out)
 * @param {{ args: string[] }} d
 * @param {boolean} ignoreScripts
 */
const installArgs = (d, ignoreScripts) => (ignoreScripts ? [...d.args, '--ignore-scripts'] : d.args);

/**
 * #773: the command that installs a Node project's dependencies in its folder: with its lockfile, the cache's own
 * install (CACHE: `npm ci --no-audit --no-fund`, pnpm / yarn `install --frozen-lockfile`; bun the same), without one
 * `<manager> install`; an unknown manager is npm. `--ignore-scripts` by installArgs' rule.
 * @param {string} manager
 * @param {{ lockfile?: string | null, ignoreScripts?: boolean }} [opts]
 */
function dependencyInstallCommand(manager, { lockfile = null, ignoreScripts = true } = {}) {
  const name = (CACHE[manager] || manager === 'bun') ? manager : 'npm';
  const d = lockfile ? (CACHE[name] || BUN) : { args: ['install'] };
  return [name, ...installArgs(d, ignoreScripts)].join(' ');
}

/**
 * #773: whether `manager` installed the folder's dependencies (`has(file)`: a file of the folder exists): the file it
 * writes at the end of an install in node_modules (CACHE's sentinel, the one deps-cache.js entryUsable reads: an empty
 * node_modules counts as missing; npm writes it without a lockfile too); Yarn 2+ its own state file or a Plug'n'Play
 * loader; bun writes none: a node_modules folder.
 * @param {(file: string) => boolean} has
 * @param {string} manager
 */
function depsInstalled(has, manager) {
  const sentinel = CACHE[manager] ? `node_modules/${CACHE[manager].sentinel}` : 'node_modules';
  const marks = manager === 'yarn' ? [sentinel, 'node_modules/.yarn-state.yml', '.pnp.cjs'] : [sentinel];
  return marks.some(has);
}

/**
 * #30: the folder's dependencies were never installed: { lockfile, manager, install } (install: the manager's own
 * command, e.g. `npm ci --no-audit --no-fund`) when it has a lockfile of a cached manager and depsInstalled says no,
 * else null.
 * @param {string | null | undefined} dir
 */
function missingDeps(dir) {
  if (!dir) return null;
  const has = (/** @type {string} */ f) => fs.existsSync(path.join(dir, f));
  const lock = lockfileOf(has);
  if (!lock || !CACHE[lock.manager] || depsInstalled(has, lock.manager)) return null;
  return { lockfile: lock.lockfile, manager: lock.manager, install: dependencyInstallCommand(lock.manager, { lockfile: lock.lockfile, ignoreScripts: false }) };
}

/**
 * #773: a Node project (a package.json in `dir`) whose dependencies were never installed (depsInstalled), with or
 * without a lockfile: { manager, lockfile (null without one) }, else null. The manager: its lockfile's, else
 * package.json's `packageManager`, else npm.
 * @param {string | null | undefined} dir
 */
function missingPackageDeps(dir) {
  if (!dir) return null;
  const has = (/** @type {string} */ f) => fs.existsSync(path.join(dir, f));
  if (!has('package.json')) return null;
  const lock = lockfileOf(has);
  let manager = lock?.manager;
  if (!manager) {
    let pkg = null;
    try { pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); } catch { /* unreadable: npm */ }
    manager = /^(npm|pnpm|yarn|bun)@/.exec(String(pkg?.packageManager || ''))?.[1] || 'npm';
  }
  if (depsInstalled(has, manager)) return null;
  return { manager, lockfile: lock?.lockfile || null };
}

module.exports = {
  CACHE,
  dependencyInstallCommand,
  depsInstalled,
  installArgs,
  missingDeps,
  missingPackageDeps,
};
