// @ts-check
// The engine's own git inside a project clone or a run's worktree. A repository, or an agent that wrote
// into its `.git`, can plant code that git runs by itself: `core.fsmonitor` (run by status, diff, add...),
// `core.hooksPath` or a hook in `.git/hooks` (run by commit, merge, rebase, checkout...). Every git the
// engine runs there turns both off with `-c core.fsmonitor=false -c core.hooksPath=<an empty folder the
// engine made>` (safeGitArgs: the command line wins over the repository's config), and gets the allowlisted
// environment (engineGitEnv: child-env.js, plus what git's own transport and signing need: the platform
// tokens for the credential helper, the SSH agent, the proxies, GnuPG), never the app's other keys.
// The engine's `--no-verify` on its commits and pushes stays as it was.
// gitLogSync(dir, args) (#580): a short synchronous `git log` read with both, '' when git cannot read it.

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

// what git needs beyond the allowlist to reach a remote and sign a commit (names, compared case-insensitively)
/** @type {string[]} */
const GIT_TRANSPORT = ['ALL_PROXY', 'GNUPGHOME', 'GPG_AGENT_INFO', 'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'SSH_AGENT_PID', 'SSH_AUTH_SOCK'];

let hooksDir = null;

/** An empty folder of the engine's (made once per process, made again if anything was written into it). */
function noHooksDir() {
  try { if (hooksDir && fs.readdirSync(hooksDir).length === 0) return hooksDir; } catch { /* gone: made again */ }
  hooksDir = fs.mkdtempSync(path.join(os.tmpdir(), 'craftorio-no-hooks-'));
  return hooksDir;
}

/** The `-c` pairs before every engine git in a clone or worktree: no fsmonitor, no hook. */
function safeGitArgs() {
  return ['-c', 'core.fsmonitor=false', '-c', `core.hooksPath=${noHooksDir().replace(/\\/g, '/')}`];
}

/** `args` with safeGitArgs first. */
const withSafeGit = (args) => [...safeGitArgs(), ...args];

/** The environment of an engine git: `base` (process.env) reduced to the allowlist and git's transport, no prompt; `extra` on top. */
function engineGitEnv(base = process.env, extra = {}) {
  // required here: safeGitArgs alone loads nothing (the test runner, affected-tests.js, copies few files)
  const { childEnv, PLATFORM_CLIS } = require('./child-env');
  return {
    ...childEnv(base, { platforms: [...PLATFORM_CLIS], passthrough: GIT_TRANSPORT }),
    GIT_TERMINAL_PROMPT: '0',
    GCM_INTERACTIVE: 'never',
    ...extra,
  };
}

/**
 * #580 a short synchronous read of a checkout's history (`git log <args>`, safe and allowlisted like every engine
 * git): its output, '' when git cannot read it (no repository, no git, a timeout). Read by repository-language.js
 * (the language of the recent commits) and conventional-commits.js (their style).
 * @param {string} dir @param {string[]} args the git log arguments @returns {string}
 */
function gitLogSync(dir, args) {
  try {
    return require('child_process').execFileSync('git', withSafeGit(['log', ...args]), {
      cwd: dir, env: engineGitEnv(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10000, windowsHide: true,
    });
  } catch {
    return '';
  }
}

/**
 * An engine git run synchronously (no turn of the event loop: a dispatch's read, affected-tests.js), its output as
 * text; throws when git fails. `env`: the environment (default engineGitEnv; affected-tests.js passes process.env, the
 * test runner copies few files); `timeout` in ms (none by default).
 * @param {string} cwd @param {string[]} args
 * @param {{ env?: NodeJS.ProcessEnv, timeout?: number, maxBuffer?: number }} [options]
 * @returns {string}
 */
function gitSync(cwd, args, { env, timeout, maxBuffer = 64e6 } = {}) {
  return require('child_process').execFileSync('git', withSafeGit(args), {
    cwd, env: env || engineGitEnv(), encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer, ...(timeout ? { timeout } : {}),
  });
}

module.exports = {
  engineGitEnv,
  GIT_TRANSPORT,
  gitLogSync,
  gitSync,
  noHooksDir,
  safeGitArgs,
  withSafeGit,
};
