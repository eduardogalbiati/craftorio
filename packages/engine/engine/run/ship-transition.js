// @ts-check
// The `ship:` transition (#260, the release workflow's Ship; split from transitions.js, #588, which calls it
// after the transition's `merge: local`): `shipGuard` (only the owner's own answer ships, and only the commit the
// suites ran on) and `shipRelease` (the machine adapter's ship: the local base pushed, the tag put; #588 the
// project's production branch and how a version lands there, `production:` / `landing:`).
// transitions.js spreads `shipMethods` into its methods.

'use strict';

const { execFileSync } = require('child_process');
const { engineGitEnv, withSafeGit } = require('../engine-git');
const { render } = require('./templates');

const shipMethods = {
  // What a `ship:` transition needs before it does anything, its `merge: local` included (#260). Only
  // the owner's own answer ships: a gate answered by anything else (the supervisor, a timeout,
  // --auto-approve) ends the run as failed (`fatal`: no `on_error` gate to try it again). And the
  // local base must still be what the suites ran on: when it moved (another run merged meanwhile), the
  // release would hold commits nobody checked, so the transition fails (to its `on_error`).
  // A simulated run (its machine adapter) has no guard: nothing ships.
  shipGuard(step) {
    this.machine.guardShip(() => {
      const by = this.ctx.steps[step.id]?.answeredBy;
      if (by !== 'user') throw Object.assign(new Error(`ship: only the owner's own answer at the gate ships a release (${step.id} was answered by ${by || 'nobody'}); nothing was merged or pushed.`), { fatal: true });
      const wt = this.worktree;
      if (!wt) throw new Error('ship needs the run\'s git worktree (orchestrator.worktree on a git repository).');
      try {
        execFileSync('git', withSafeGit(['merge-base', '--is-ancestor', `refs/heads/${wt.base}`, 'HEAD']), { env: engineGitEnv(), cwd: wt.workDir || wt.dir, windowsHide: true, timeout: 10000, stdio: 'ignore' });
      } catch {
        throw new Error(`ship: the local ${wt.base} has commits this run did not check (it moved since the suites ran). Stop this run and check the release again; nothing was merged or pushed.`);
      }
    });
  },

  // The `ship: { tag, build? }` transition (#260, the release workflow's Ship), after `shipGuard` and
  // the transition's merge: pushes the local base to origin, never forced, and tags that commit
  // (shipRelease in packages/engine/domains/releases/releases.js), which must be the worktree's (what the suites ran on). A
  // simulation pushes nothing. A failure (origin moved, the tag exists elsewhere) goes to the
  // transition's `on_error`, like a failed merge.
  async shipRelease(step, ship, scope) {
    const tag = render(String(ship.tag), scope).trim();
    // #588: `production:` the project's production branch (a template; empty or the base: one branch, as before)
    const production = ship.production ? render(String(ship.production), scope).trim() : '';
    // #588 `landing:` pull_request when the team takes a version up by pull request (else a merge)
    const landing = ship.landing ? render(String(ship.landing), scope).trim() : '';
    const wt = this.worktree;
    const r = await this.machine.ship({ repo: wt?.repo, base: wt?.base, tag, expect: this.worktreeHead(), ...(production ? { production } : {}), ...(production && landing ? { landing } : {}) });
    if (r.skipped) {
      this.emitEvent('action.executed', { command: `ship: ${tag}`, skipped: true, output: r.output });
      this.ctx.release = { tag, simulated: true, ...(production ? { production } : {}) };
      return;
    }
    const to = r.production ? { production: r.production } : {};
    this.emitEvent('release.shipped', { tag: r.tag, base: r.base, ...to, commit: r.commit, pushed: r.pushed, commits: r.commits.length, issues: r.issues });
    this.ctx.release = { tag: r.tag, base: r.base, ...to, commit: r.commit, pushed: r.pushed, issues: r.issues };
    // `build:` an optional command run once the release is out (a template; empty: none)
    const build = ship.build ? render(String(ship.build), scope).trim() : '';
    if (build) await this.runAction(build);
  },
};

module.exports = { shipMethods };
