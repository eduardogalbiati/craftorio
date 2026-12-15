// @ts-check
// What held the engine's thread (#657): while a synchronous call runs, no channel answers. `timed(what, fn)` runs a
// synchronous piece of work and records how long it took; the engine's synchronous git (engine-git.js) and the
// synchronous part of every channel (service/areas/engine-load.js) go through it. `heldSince(at)` gives the ones that ended
// since a moment, the longest first: what the engine's load log names when its event loop ran late. `heldTotals()`
// gives each one's calls, total and longest since the process started: which synchronous calls are short, and which
// are not. In memory only; each thread has its own (a worker's work never holds the engine).

'use strict';

const { performance } = require('perf_hooks');

// the last pieces of work kept for heldSince; shorter ones than KEPT_MS are only counted
const KEPT = 200;
const KEPT_MS = 5;

/** @type {{ what: string, ms: number, at: number }[]} */
const held = [];
/** @type {Map<string, { count: number, total: number, max: number }>} */
const totals = new Map();

/** Records `ms` of synchronous work that ends now. @param {string} what @param {number} ms */
function noteHeld(what, ms) {
  const t = totals.get(what) || { count: 0, total: 0, max: 0 };
  totals.set(what, { count: t.count + 1, total: t.total + ms, max: Math.max(t.max, ms) });
  if (ms < KEPT_MS) return;
  held.push({ what, ms, at: performance.now() });
  if (held.length > KEPT) held.shift();
}

/**
 * Runs `fn` (synchronous) and records its time under `what`; its result or error is unchanged.
 * @template T @param {string} what @param {() => T} fn @returns {T}
 */
function timed(what, fn) {
  const start = performance.now();
  try { return fn(); } finally { noteHeld(what, performance.now() - start); }
}

/** The work that ended since `at` (performance.now()), the longest first. @param {number} at */
const heldSince = (at) => held.filter((h) => h.at >= at).sort((a, b) => b.ms - a.ms).map(({ what, ms }) => ({ what, ms: Math.round(ms) }));

/** Every piece of work since the process started: { what, count, total, max } in ms, the longest call first. */
const heldTotals = () => [...totals].map(([what, t]) => ({ what, count: t.count, total: Math.round(t.total), max: Math.round(t.max) })).sort((a, b) => b.max - a.max || b.total - a.total);

module.exports = {
  heldSince,
  heldTotals,
  noteHeld,
  timed,
};
