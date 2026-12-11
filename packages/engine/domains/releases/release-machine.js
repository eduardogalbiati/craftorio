// @ts-check
// The releases module's operations of the run's machine adapter (#353, moved out of engine/machine-actions.js, #177):
// a transition's `ship: { tag }` (shipRelease), a Local run's push_main (pushBase, #861) and the run's issues left
// open after it (closeLeftOpen, #467), and the release steps' writes (the product's version command, #46; the
// release version, #325; the release notes, #224). They join the adapter through the run's step registry
// (engine/run/step-registry.js): machine-actions.js adds `real({ runCommand })` to its real adapter and
// `simulated()` to its simulated one.

'use strict';

const {
  closeLeftOpen,
  pushBase,
  shipRelease,
  writeProductVersion,
  writeReleaseNotes,
  writeReleaseVersion,
} = require('./releases');
const {
  bringFix,
  shipVersion,
} = require('./release-production');

// the real adapter's operations; runCommand: the adapter's command runner (a transition's action, #470)
/** @param {{ runCommand: (cmd: string, opts?: any) => Promise<any> }} helpers */
function real({ runCommand }) {
  return {
    // #588: a two-branch project ships the work branch's commit up to its production branch (shipVersion)
    /** @param {any} opts */
    ship: ({ repo, base, tag, expect, production, landing }) => (production && production !== base
      ? shipVersion({ repo, base, production, tag, expect, landing })
      : shipRelease({ repo, base, tag, expect })),
    // #861: a Local run's push_main pushes the local base (a local-folder origin: fast-forwarded there)
    /** @param {any} opts */
    pushBase: ({ repo, base }) => pushBase({ repo, base }),
    // #588: a Local hotfix merged into the local production branch brought to the local work branch (pushed with it)
    /** @param {any} opts */
    bringFix: ({ repo, from, to, push }) => bringFix({ repo, from, to, push }),
    // #467: after that push, the run's issues still open closed with a comment naming the commit (the platform's own
    // close given 10 s first)
    /** @param {any} o */
    closeLeftOpen: (o) => closeLeftOpen({ ...o, settleMs: 10e3 }),
    // #46: the product's own version command runs as a transition's action does
    /** @param {any} opts */
    writeProductVersion: ({ passthrough = [], ...opts }) => writeProductVersion({ ...opts, mock: false, run: (/** @type {string} */ cmd, /** @type {any} */ o) => runCommand(cmd, { ...o, passthrough }) }),
    /** @param {any} opts */
    writeReleaseVersion: (opts) => writeReleaseVersion({ ...opts, mock: false }),
    /** @param {any} opts */
    writeReleaseNotes: (opts) => writeReleaseNotes({ ...opts, mock: false }),
  };
}

// the simulated adapter's operations: nothing ships, pushes or closes; the writes say what a real run would set
function simulated() {
  return {
    ship: () => Promise.resolve({ skipped: true, output: '[mock] release not pushed, not tagged' }),
    pushBase: () => Promise.resolve({ skipped: true, pushed: false, commits: [], output: '[mock] local base not pushed' }),
    bringFix: () => Promise.resolve({ brought: false, commit: null, skipped: true }),
    closeLeftOpen: () => Promise.resolve({ closed: [], already: [], failed: [], skipped: '[mock] no issue closed' }),
    // runs and writes nothing: say what a real run would set
    /** @param {any} opts */
    writeProductVersion: ({ passthrough: _, ...opts }) => writeProductVersion({ ...opts, mock: true }),
    /** @param {any} opts */
    writeReleaseVersion: (opts) => writeReleaseVersion({ ...opts, mock: true }),
    /** @param {any} opts */
    writeReleaseNotes: (opts) => writeReleaseNotes({ ...opts, mock: true }),
  };
}

module.exports = {
  real,
  simulated,
};
