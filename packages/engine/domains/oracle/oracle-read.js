// @ts-check
// Bounded file reads and local, read-only Git for the Oracle's tools and gate brief (#714).
'use strict';

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { engineGitEnv, withSafeGit } = require('../../engine/engine-git');

const GIT_TIMEOUT_MS = 30e3;
const MAX_FILE_BYTES = 40 * 1024;

/** @param {string} root @param {string} rel */
/** `rel` inside `root`, or throws (no absolute path, no "..", no escape through a link). */
function insidePath(root, rel) {
  const base = fs.realpathSync(root);
  const full = path.resolve(base, String(rel || '.'));
  const real = fs.existsSync(full) ? fs.realpathSync(full) : full;
  const r = path.relative(base, real);
  if (r.startsWith('..') || path.isAbsolute(r)) throw new Error(`${rel} is outside the folder.`);
  return real;
}

// A folder listing, or at most MAX_FILE_BYTES of a file from byte `offset`, with a note when more follows.
/** @param {string} root @param {string} rel */
function readInside(root, rel, offset = 0) {
  const file = insidePath(root, rel);
  const st = fs.statSync(file);
  if (st.isDirectory()) {
    return fs.readdirSync(file, { withFileTypes: true }).map((e) => (e.isDirectory() ? `${e.name}/` : e.name)).sort().join('\n');
  }
  if (!st.isFile()) throw new Error('Only regular files and directories can be read.');
  const start = Math.min(Math.max(0, Math.floor(Number(offset) || 0)), st.size);
  const buf = Buffer.alloc(Math.min(MAX_FILE_BYTES, st.size - start));
  const fd = fs.openSync(file, 'r');
  try { fs.readSync(fd, buf, 0, buf.length, start); } finally { fs.closeSync(fd); }
  const end = start + buf.length;
  return end < st.size ? `${buf.toString('utf8')}\n… (cut: the file has ${st.size} bytes; read on with offset ${end})` : buf.toString('utf8');
}

/** @param {string} folder @param {string} command @param {string[]} args @param {Record<string, string>} [env] @returns {Promise<string>} */
function git(folder, command, args, env) {
  const extra = ['diff', 'log', 'show'].includes(command) ? ['--no-ext-diff', '--no-textconv'] : [];
  return new Promise((resolve, reject) => {
    execFile('git', withSafeGit(['--no-pager', '--no-optional-locks', '-c', 'core.pager=cat', '-C', folder, command, ...extra, ...args]), {
      timeout: GIT_TIMEOUT_MS, maxBuffer: 8e6, windowsHide: true, env: { ...engineGitEnv(), GIT_EXTERNAL_DIFF: '', GIT_PAGER: 'cat', GIT_TERMINAL_PROMPT: '0', ...env },
    }, (err, stdout, stderr) => (err && !stdout ? reject(new Error(String(stderr || err.message).trim())) : resolve(stdout)));
  });
}

module.exports = {
  git,
  insidePath,
  MAX_FILE_BYTES,
  readInside,
};
