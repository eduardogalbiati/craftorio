// @ts-check
// The folders an npm workspaces root names (#141, shared by the deps cache #599, the project's facts and the
// local preview's monorepo apps; a utility in scripts/layers.js: only fs and path). subfolders(dir, keep): a
// folder's project subfolders (dot folders and node_modules aside), #510's subprojects too. workspaceFolders(dir, pkg) reads `pkg.workspaces` (an array or
// { packages }) and expands each glob it supports: `<folder>/*` is <folder>'s subfolders (dot folders and
// node_modules aside, as npm does), a plain folder is that folder (not checked: callers read its
// package.json). A leading `./` and trailing slashes are dropped; `..` is refused. Anything else (`*`,
// `**`, `{a,b}`, `!x`) is not expanded and sets `unsupported`: a strict caller (the deps cache) gives up,
// a tolerant one keeps the folders it got.
// → null without a workspaces list, else { dirs: ['packages/a', …] (relative, '/', sorted, unique), unsupported }

const fs = require('fs');
const path = require('path');

const GLOB_CHARS = /[*?!{}[\]]/;

/**
 * @param {string} dir the workspaces root
 * @param {any} pkg its parsed package.json
 * @returns {{ dirs: string[], unsupported: boolean } | null}
 */
function workspaceFolders(dir, pkg) {
  const globs = Array.isArray(pkg?.workspaces) ? pkg.workspaces : pkg?.workspaces?.packages;
  if (!Array.isArray(globs)) return null;
  const dirs = new Set();
  let unsupported = false;
  for (const g of globs) {
    const rel = String(g ?? '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
    const star = rel.endsWith('/*');
    const parent = star ? rel.slice(0, -2) : rel;
    if (!parent || GLOB_CHARS.test(parent) || parent.split('/').includes('..') || path.isAbsolute(parent)) { unsupported = true; continue; }
    if (!star) { dirs.add(parent); continue; }
    for (const name of subfolders(path.join(dir, parent))) dirs.add(`${parent}/${name}`);
  }
  return { dirs: [...dirs].sort(), unsupported };
}

/**
 * The names of `dir`'s subfolders a project lives in (dot folders and node_modules aside, as npm does), sorted,
 * that `keep(path)` accepts; [] when `dir` cannot be read. #510: the deps cache's subprojects and the
 * dependency check's manifest folders read them too.
 * @param {string} dir
 * @param {(folder: string) => boolean} [keep] given each subfolder's full path
 * @returns {string[]}
 */
function subfolders(dir, keep = () => true) {
  /** @type {fs.Dirent[]} */
  let list = [];
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  return list
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules' && keep(path.join(dir, e.name)))
    .map((e) => e.name)
    .sort();
}

// #575: dependency folders one level down that are not the project's own (dot folders and node_modules: subfolders)
const NOT_PROJECTS = new Set(['vendor']);

/**
 * #575 The subfolders the project's own code lives in, one level down: subfolders() without the dependency folders
 * (vendor/); read by the test commands, the Python dependencies and the language of a project with nothing at its root.
 * @param {string} dir
 * @param {(folder: string) => boolean} [keep] given each subfolder's full path
 * @returns {string[]}
 */
function projectSubfolders(dir, keep = () => true) {
  return subfolders(dir, (sub) => !NOT_PROJECTS.has(path.basename(sub)) && keep(sub));
}

/** #575 Whether a folder's name is a dependency folder, never the project's own (vendor/). */
const isDependencyFolder = (/** @type {string} */ name) => NOT_PROJECTS.has(name);

module.exports = {
  isDependencyFolder,
  projectSubfolders,
  subfolders,
  workspaceFolders,
};
