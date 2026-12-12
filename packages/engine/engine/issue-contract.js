// @ts-check
// What an issue calls its design or its contract is a precondition, not a detail (#609). Without a model:
// - refreshClone(dir, branch): the clone of the project's documents repository brought up to date before the agents
//   read it, its default branch (input docs_branch) by the rule of the project's own (engine/branch-update.js
//   updateBranch: fetched, fast-forwarded only when clean, checked out and behind; one update per folder at a time, so
//   two runs starting together share it). Never touches the person's work: otherwise it says why and from when its
//   files are. → { status: 'updated' | 'current' | 'stale' | 'none', reason?, as_of?, from?, to? }; 'none' without a
//   remote or that branch; never throws.
// - namedPaths(text): the files and folders a run's task (its issues' bodies) names as its design or contract: a
//   backticked path on a line that says "design", "contract" or "documents repository"; `where` is 'docs' when the
//   line places it in the documents repository (by those words, or by its name, `docsName`: "of acme/docs"), else
//   'repo'; `within` is the folder named before it on the same line ("`designs/cart/`: `mockup.html`"). Not looked for: a path marked as new (`(new)` after it,
//   "new file", "create" or "add" right before it, or the target of "move … to", "rename … to", "split … into"), a
//   placeholder (`<name>`, `*`), a URL, and the `## Expected files` sections (the files the change touches,
//   expected-files.js).
// - missingNamed({ text, docsRepo, repo, docsFolder }): those of namedPaths not on disk, with the folder each was looked
//   for in ({ path, where, kind, looked_in }); a name is also there when it is inside its `within` folder. A path in the documents repository is not looked for when the project has none
//   (docsRepo empty), nor a repository path without its folder. #704 each path is looked for where it lives
//   (placeOf): one the issue places in the documents repository that is code (in the code checkout, or starting
//   with a folder only the code has, `packages/…`) is looked for in the code checkout (`where: 'repo'`); `kind`
//   'document' (the documents repository, or under the documents folder: docs_folder, docs/work) or 'code'.
// - contractMissingOf(ctx): the run summary's `contract_missing` (workflow.js finish), {} when the run went on
//   with everything the issue names.
// The run's gate on them: packages/engine/engine/run/issue-preconditions.js.

'use strict';

const fs = require('fs');
const path = require('path');
const { HEADING } = require('@craftorio/shared/issue-links');
const { tryGit } = require('./git-exec');
const { updateBranch } = require('./branch-update');
const { DOCS_FOLDER: DOCS_WORK } = require('./work-item');

// when the clone's files were last brought from its remote: its last fetch, else its HEAD commit
async function asOf(dir) {
  const fetchHead = await tryGit(['rev-parse', '--git-path', 'FETCH_HEAD'], dir);
  if (fetchHead) {
    try { return fs.statSync(path.resolve(dir, fetchHead)).mtime.toISOString(); } catch { /* never fetched */ }
  }
  return (await tryGit(['log', '-1', '--format=%cI', 'HEAD'], dir)) || null;
}

// why updateBranch left the clone where it was, in the run's log
const plain = (/** @type {unknown} */ s) => String(s || '').split('\n')[0].replace(/[()]/g, '');
const STALE = {
  'fetch-failed': (u) => `fetch failed: ${plain(u.reason)}`,
  diverged: (u, branch) => `its ${branch} has diverged from origin/${branch}`,
  dirty: () => 'it has local changes',
  'other-branch': (u, branch) => `it is not on its ${branch}`,
  'not-moved': (u, branch) => `its ${branch} could not be fast-forwarded`,
};
const NONE = { 'not-git': 'not a git repository', 'no-remote': 'it has no remote', 'no-branch': 'it has no such branch' };

/**
 * @param {string} dir
 * @param {string} [branch] the documents repository's default branch (input docs_branch); else the one checked out
 * @returns {Promise<{ status: 'updated' | 'current' | 'stale' | 'none', reason?: string, as_of?: string | null, from?: string, to?: string }>}
 */
async function refreshClone(dir, branch = '') {
  if (!dir || !fs.existsSync(dir)) return { status: 'none', reason: 'the folder does not exist' };
  const name = String(branch || '').trim() || (await tryGit(['symbolic-ref', '--quiet', '--short', 'HEAD'], dir));
  if (!name) return { status: 'none', reason: 'it is on no branch' };
  let u;
  try {
    u = await updateBranch(dir, name);
  } catch (e) {
    u = { state: 'fetch-failed', reason: e?.message };
  }
  if (u.state === 'moved') return { status: 'updated', from: u.from || '', to: u.to || '' };
  if (u.state === 'equal' || u.state === 'ahead') return { status: 'current' };
  if (NONE[u.state]) return { status: 'none', reason: NONE[u.state] };
  return { status: 'stale', reason: (STALE[u.state] || STALE['not-moved'])(u, name), as_of: await asOf(dir) };
}

const EXPECTED = /^expected files\b/i;
const CONTRACT_LINE = /\b(design|designs|contract|contracts|mockup|mockups)\b|\bdoc(ument)?s repo(sitory)?\b/i;
const DOCS_LINE = /\bdoc(ument)?s repo(sitory)?\b/i;
// a path marked as new: `(new)` after it, or "new file", "create" or "add" right before it, or the "to" / "into"
// of a "move … to", "rename … to" or "split … into" (where the change puts something, not where it is)
const NEW_BEFORE = /(\bnew (file|folder|directory)|\b(create|creates|add|adds)( the)?( new)?( file| folder| directory)?|\b(move|moves|rename|renames|split|splits)\b.*\b(to|into))\s*$/i;
const CODE = /`([^`\n]+)`(\s*\(new\))?/gi;

// a backticked token that is a path: a folder (`a/b/`), a file with an extension, or a/b; no placeholder, glob,
// URL, command or space
function asPath(token) {
  const p = String(token).trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (!p || /[\s<>*{}$|]/.test(p) || /^[a-z][a-z0-9+.-]*:/i.test(p) || p.startsWith('-') || p.startsWith('/')) return null;
  if (p.split('/').includes('..')) return null;
  return p.includes('/') || /\.[a-z0-9]{1,8}$/i.test(p) ? p : null;
}

// whether a line names the documents repository by its name: `craftorio-docs` or `owner/craftorio-docs`, a word of its own
const saysRepo = (line, name) => !!name && new RegExp(`(^|[^\\w-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'i').test(line);

/**
 * @param {string} text
 * @param {{ docsName?: string }} [options] the documents repository's name, without its owner
 * @returns {Array<{ path: string, where: 'docs' | 'repo', within?: string }>}
 */
function namedPaths(text, { docsName = '' } = {}) {
  /** @type {Array<{ path: string, where: 'docs' | 'repo', within?: string }>} */
  const out = [];
  let expected = false;
  for (const line of String(text || '').split(/\r?\n/)) {
    const heading = HEADING.exec(line);
    if (heading) { expected = EXPECTED.test(heading[1]); continue; }
    if (expected || !CONTRACT_LINE.test(line)) continue;
    const where = DOCS_LINE.test(line) || saysRepo(line, docsName) ? 'docs' : 'repo';
    let folder = '';
    for (const m of line.matchAll(CODE)) {
      const marked = !!m[2] || NEW_BEFORE.test(line.slice(0, m.index));
      const p = marked ? null : asPath(m[1]);
      if (p && !out.some((o) => o.path === p && o.where === where)) out.push({ path: p, where, ...(folder ? { within: folder } : {}) });
      if (p && p.endsWith('/') && p.indexOf('/') < p.length - 1) folder = p;
    }
  }
  return out;
}

const there = (root, p) => !!root && fs.existsSync(path.join(root, ...p.replace(/\/$/, '').split('/')));
const found = (root, p, within) => there(root, p) || (!!within && there(root, `${within}${p}`));
// the folder a path starts with (`packages/` of `packages/engine/x.js`), '' for a bare file name
const topFolder = (p) => (p.includes('/') ? p.split('/')[0] : '');
// #704 a document path: under the documents folder (docs_folder, `docs/work` by default)
function isDocumentPath(p, docsFolder = '') {
  const folders = [DOCS_WORK, String(docsFolder || '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '')].filter(Boolean);
  return folders.some((f) => p === f || p.startsWith(`${f}/`));
}

/**
 * #704 where a path the issue places in the documents repository lives: 'code' when it exists in the code checkout,
 * or when it is nowhere and starts with a folder of the code that the documents repository does not have
 * (`packages/…`); else 'document'. A path under the documents folder is always a document.
 * @param {string} p @param {string | undefined} within @param {{ docsRepo: string, repo: string, docsFolder: string }} roots
 * @returns {'code' | 'document'}
 */
function placeOf(p, within, { docsRepo, repo, docsFolder }) {
  const full = within ? `${within}${p}` : p;
  if (isDocumentPath(full, docsFolder) || found(docsRepo, p, within)) return 'document';
  if (found(repo, p, within)) return 'code';
  const top = topFolder(full);
  return top && there(repo, top) && !there(docsRepo, top) ? 'code' : 'document';
}

/**
 * Those of namedPaths not on disk. #704 each looked for where it lives: a code path the issue places in the documents
 * repository is looked for in the code checkout (placeOf); `kind` says which it is, a document or code.
 * @param {{ text: string, docsRepo?: string, repo?: string, docsFolder?: string }} where
 * @returns {Array<{ path: string, where: 'docs' | 'repo', kind: 'code' | 'document', looked_in: string }>}
 */
function missingNamed({ text, docsRepo = '', repo = '', docsFolder = '' }) {
  const out = [];
  const exists = (root) => !!root && fs.existsSync(root);
  const roots = { docsRepo: exists(docsRepo) ? docsRepo : '', repo: exists(repo) ? repo : '', docsFolder };
  for (const { within, ...n } of namedPaths(text, { docsName: docsRepo ? path.basename(docsRepo) : '' })) {
    if (n.where === 'docs' && !roots.docsRepo) continue; // no documents repository: what the issue places there is not looked for
    const where = n.where === 'docs' && placeOf(n.path, within, roots) === 'code' ? 'repo' : n.where;
    const root = where === 'docs' ? roots.docsRepo : roots.repo;
    if (!root || found(root, n.path, within)) continue;
    /** @type {'code' | 'document'} */
    const kind = where === 'docs' || isDocumentPath(within ? `${within}${n.path}` : n.path, docsFolder) ? 'document' : 'code';
    out.push({ ...n, where, kind, looked_in: root });
  }
  return out;
}

/**
 * The run summary's `contract_missing` (what the run went on without, ctx.contract_missing), else nothing
 * @param {Record<string, any>} ctx
 */
function contractMissingOf(ctx) {
  const missing = ctx?.contract_missing;
  return Array.isArray(missing) && missing.length ? { contract_missing: missing } : {};
}

module.exports = {
  contractMissingOf,
  missingNamed,
  namedPaths,
  refreshClone,
};
