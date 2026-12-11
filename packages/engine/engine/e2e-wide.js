// @ts-check
// A change every screen loads (#522): the project's `e2e-suites.json` lists, besides its screen suites,
// the paths that count as "every screen" (`everyScreen`: globs, a `!glob` leaves files out), e.g.
//   "everyScreen": ["packages/shared/**", "packages/ui-kit/*.js", "!**/test/**", "!*.md"]
// A changed file there that no suite's `sources` names reaches every screen: the run's E2E selection
// (scripts/e2e-screens.js selectE2e) takes every suite, and feature.yaml runs its e2e step even when
// the issue got no scenario of its own (the `e2e_wide` template filter). A file a suite names (a model
// one screen reads) stays narrow: that suite only. No e2e-suites.json, or no `everyScreen`: none.
//   everyScreenFiles(root, files)   the changed files that reach every screen, in their order
//   wideChange(root, base)          the same for the files changed since base ([] when git fails)
// #619 (owner 2026-12-11): every workflow that changes code runs the project's E2E suite after its green unit
// suite, whole by default (the `e2e_due` template filter); a change of documents only runs none.
//   isDocFile(name)                 a document, not code (#84: text and markup documents, images, LICENSE…)
//   codeChange(root, base)          whether a file changed since base is code (true when git fails: run it)
//   e2eDue(inputs, root)            whether the E2E suite runs: e2e_tests write_and_run, the tests run here
//                                   (tests_where not ci), a change of code, and e2e_selection full or changed
//                                   (smoke: none, these workflows have no scenario of their own)

'use strict';

const fs = require('fs');
const path = require('path');
const {
  globListMatcher,
  globToRegExp,
} = require('@craftorio/shared/globs');
const { changedFiles } = require('./affected-tests');

const slash = (f) => String(f).replace(/\\/g, '/');

// { suites, everyScreen } of the project's e2e-suites.json; null without a readable one
function readConfig(root) {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(String(root), 'e2e-suites.json'), 'utf8'));
    return data && typeof data === 'object' ? data : null;
  } catch { return null; }
}

/** The files of `files` that reach every screen (`everyScreen`, not left out, named by no suite). */
function everyScreenFiles(root, files = []) {
  const config = root ? readConfig(root) : null;
  const globs = Array.isArray(config?.everyScreen) ? config.everyScreen.map(String) : [];
  if (!globs.some((g) => !g.startsWith('!'))) return [];
  const every = globListMatcher(globs);
  const named = (Array.isArray(config.suites) ? config.suites : []).flatMap((s) => (s.sources || []).map((g) => globToRegExp(g)));
  return files.map(slash).filter((f) => every.test(f) && !named.some((re) => re.test(f)));
}

/** The files changed since `base` that reach every screen; [] without a folder, a base, or when git fails. */
function wideChange(root, base) {
  if (!root || !base || !fs.existsSync(String(root))) return [];
  if (!readConfig(root)?.everyScreen) return [];
  let files;
  try { files = changedFiles(String(root), String(base)); } catch { return []; }
  return everyScreenFiles(root, files);
}

// #84: a document, not code: text and markup documents, images, and the extensionless files a repository keeps
// next to them, upper-case only (LICENSE, README, NOTICE…: Makefile, Dockerfile and scripts are code); dotfiles
// (.gitignore, .editorconfig) are neither
const DOC_EXTENSION = /\.(md|markdown|mdx|txt|rst|adoc|asciidoc|org|pdf|png|jpe?g|gif|svg|webp|ico)$/i;
const DOC_NAME = /^[A-Z][A-Z0-9_-]*$/;
const isDocFile = (/** @type {string} */ name) => DOC_EXTENSION.test(name) || DOC_NAME.test(name);

/** Whether a file changed since `base` is code; nothing changed: false; no folder, no base or git failing: true. */
function codeChange(root, base) {
  if (!root || !base || !fs.existsSync(String(root))) return true;
  let files;
  try { files = changedFiles(String(root), String(base)); } catch { return true; }
  return files.some((f) => !isDocFile(path.posix.basename(slash(f))));
}

/**
 * #619: whether a green unit suite goes on to the project's E2E suite. These workflows write no scenario
 * of their own: `full` runs the whole suite, `changed` the suites of the screens the branch changed
 * (its command's `--changed <base>`), `smoke` none (it only adds the issue's own scenarios).
 * @param {any} inputs the run's inputs (e2e_tests, tests_where, e2e_selection, base_branch)
 * @param {string} root the run's worktree
 */
function e2eDue(inputs, root) {
  if (!inputs || inputs.e2e_tests !== 'write_and_run' || inputs.tests_where === 'ci') return false;
  if (inputs.e2e_selection === 'smoke') return false;
  return codeChange(root, inputs.base_branch);
}

module.exports = {
  codeChange,
  e2eDue,
  everyScreenFiles,
  isDocFile,
  wideChange,
};
