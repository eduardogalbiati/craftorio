// @ts-check
// #598 The copy that is thrown away (`type: throwaway_copy`, the probe's first step; any workflow may use it): a
// clone of the person's repository under a root folder of the workspace (never inside the repository, never a
// `git worktree` of it: the person's folder, branches and remote stay as they were). The copy's origin is the
// person's remote (its URL), or none: a push from the copy never reaches the person's folder.
// - makeThrowawayCopy({ repo, root, id }) → { dir }
// - removeThrowawayCopy(dir) → whether it is gone (false while a process holds a file)
// - cleanupThrowawayCopies(root, { active }) → the copies removed: what a stopped run or a closed app left behind
//   (the service's cleanup pass, at start and every 30 minutes), never one an active run uses.
// - cleanupRunCopies({ runsDir, active }) → the same for the workspace's runs folder, never one of a live run.
// - methods: makeRunThrowawayCopy(repo, root) and removeRunThrowawayCopy(), the run's own copy (this.throwawayCopy);
//   restoreRunThrowawayCopy(current), a resumed or recovered run's copy back (workflow.js start);
//   dropRunProbeBranches(), the probe's pushed branch deleted from the remote (the report, the run's end: stopped
//   halfway during its pull request); #610 runThrowawayCopyCommands(dir), the install and build commands its files say.
// Git through the engine's runner (git-exec.js: no hook, no fsmonitor, the allowlisted environment).

'use strict';

const fs = require('fs');
const path = require('path');
const { git, tryGit } = require('../git-exec');
const { runState } = require('../worktree');
const { projectCommands } = require('./project-commands');

/**
 * @param {{ repo: string, root: string, id?: string }} opts
 * @returns {Promise<{ dir: string }>}
 */
async function makeThrowawayCopy({ repo, root, id }) {
  const from = path.resolve(repo);
  const dir = path.resolve(root, id || `copy-${Date.now().toString(36)}`);
  const rel = path.relative(from, dir);
  if (!rel.startsWith('..') && !path.isAbsolute(rel)) throw new Error(`The throwaway copy must be outside the repository (${dir}).`);
  fs.mkdirSync(root, { recursive: true });
  if (fs.existsSync(dir)) removeThrowawayCopy(dir);
  await git(['clone', '--quiet', '--no-hardlinks', from, dir], root, { timeout: 10 * 60e3 });
  // the person's remote, never the person's folder: a push from the copy goes nowhere near it
  const remote = await tryGit(['remote', 'get-url', 'origin'], from);
  if (remote) await git(['remote', 'set-url', 'origin', remote], dir);
  else await git(['remote', 'remove', 'origin'], dir);
  return { dir };
}

/** The copy removed, tolerant (removeRunTmp's way): false when it stays (a process holds a file). */
function removeThrowawayCopy(dir) {
  if (!dir) return true;
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  } catch {
    return false;
  }
  return !fs.existsSync(dir);
}

/**
 * The copies left under `root` (one per run, named by its id), but those named in `active` (run ids or
 * folders) and those whose run `live` says is still going (another app process, a gate waiting).
 * @param {string} root
 * @param {{ active?: Iterable<string> | (() => Iterable<string>), live?: (name: string) => boolean }} [opts]
 * @returns {string[]} the folders removed
 */
function cleanupThrowawayCopies(root, { active = [], live = () => false } = {}) {
  let names;
  try { names = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch { return []; }
  const kept = new Set([...(typeof active === 'function' ? active() : active)].map((a) => path.basename(String(a))));
  const removed = [];
  for (const name of names) {
    if (kept.has(name) || live(name)) continue;
    const dir = path.join(root, name);
    if (removeThrowawayCopy(dir)) removed.push(dir);
  }
  return removed;
}

/**
 * The service's cleanup pass (service/areas/runs.js): the copies under <workspace>/probe-copies (next to
 * `runsDir`) of runs neither in `active` nor live (runState: another app process, a gate waiting). Never throws.
 * @param {{ runsDir: string, active?: () => Iterable<string> }} opts
 */
function cleanupRunCopies({ runsDir, active = () => [] }) {
  try {
    return cleanupThrowawayCopies(path.join(path.dirname(runsDir), 'probe-copies'), {
      active,
      live: (name) => runState(path.join(runsDir, name)).live,
    });
  } catch (e) {
    console.error('throwaway copies cleanup:', e.message);
    return [];
  }
}

// the run's own copy (this.throwawayCopy), as WorkflowRun methods (run/steps.js): the probe's step (a module
// above the run, domains/probe) and the run's end (checkout.js finishWorktree) reach it through `this`, so
// neither requires this file (scripts/module-cycle-edges.json may only shrink)
const methods = {
  /** @param {string} repo @param {string} root @returns {Promise<string>} the copy's folder */
  async makeRunThrowawayCopy(repo, root) {
    const { dir } = await makeThrowawayCopy({ repo, root, id: this.runId || undefined });
    this.throwawayCopy = dir;
    return dir;
  },

  /**
   * #610 The install and build commands the copy's files say (project-commands.js), for a probe given none.
   * @param {string} dir @returns {{ install_command: string, build_command: string }}
   */
  runThrowawayCopyCommands(dir) {
    return projectCommands(dir);
  },

  /** @returns {boolean} whether the run's copy is gone (true when it has none) */
  removeRunThrowawayCopy() {
    const removed = removeThrowawayCopy(this.throwawayCopy);
    if (removed) this.throwawayCopy = null;
    return removed;
  },

  /**
   * A resumed (#368) or recovered (#607) run's copy, after setupWorktree: its copy step's output.dir becomes the
   * run's checkout again when the folder is still there; gone, the run goes back to the copy step (but at the
   * report or the end, which need no copy).
   * @param {string} current the step the run starts at @returns {string} the step it starts at
   */
  restoreRunThrowawayCopy(current) {
    const step = this.wf.steps.find((s) => s.type === 'throwaway_copy' && this.ctx.steps?.[s.id]?.output?.dir);
    if (!step) return current;
    const dir = this.ctx.steps[step.id].output.dir;
    const log = (level, message) => this.emitEvent('log', { level, kind: 'throwaway_copy', step_id: step.id, message });
    if (fs.existsSync(dir)) {
      this.throwawayCopy = dir;
      this.ctx.worktree_dir = dir;
      log('info', `${step.id}: the run goes on in its throwaway copy ${dir}`);
      return current;
    }
    if (current === 'end' || this.wf.steps.find((s) => s.id === current)?.type === 'probe_report') return current;
    log('warn', `${step.id}: the throwaway copy ${dir} is gone: the run makes a new one and goes on from ${step.id}`);
    return step.id;
  },

  /**
   * The probe's branch pushed from the run's copy, deleted from the remote (which closes its pull request on
   * GitHub): `probe/<run id>` and the probe/ branches the run's steps answered, only when the copy pushed it (its
   * origin/<branch> ref) and the person has no local branch of that name. Never throws.
   * @returns {Promise<string[]>} the branches deleted
   */
  async dropRunProbeBranches() {
    const dir = this.throwawayCopy;
    if (!dir || !fs.existsSync(dir)) return [];
    const answered = Object.values(this.ctx.steps || {}).map((st) => st?.output?.branch).filter((b) => typeof b === 'string' && b.startsWith('probe/'));
    const names = [...new Set([`probe/${this.runId}`, ...answered])];
    const repo = this.ctx.inputs?.repo_path || '';
    const dropped = [];
    for (const name of names) {
      if (!(await tryGit(['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${name}`], dir))) continue;
      if (repo && (await tryGit(['rev-parse', '--verify', '--quiet', `refs/heads/${name}`], repo))) continue;
      if ((await tryGit(['push', 'origin', '--delete', name], dir)) != null) dropped.push(name);
    }
    if (dropped.length) this.emitEvent('log', { level: 'info', kind: 'throwaway_copy', message: `throwaway copy: deleted the probe's remote branch ${dropped.join(', ')}` });
    return dropped;
  },
};

module.exports = {
  cleanupRunCopies,
  cleanupThrowawayCopies,
  makeThrowawayCopy,
  methods,
  removeThrowawayCopy,
};
