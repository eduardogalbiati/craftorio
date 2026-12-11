// @ts-check
// The state of a security finding (#154), moved down from packages/engine/domains/security/security-findings.js so
// the project panel's grades (#597, domains/project/project-grades.js) read the same rule without requiring the
// security module (security requires project: the module cycle may only shrink).
// - stateOf(f, store, now): fixed, accepted (until its date), new (first seen in the store's last run) or known;
// - isOpen(f, store, now): new or known, what is still to be done;
// - SEVERITIES: the severities, the worst first (security-parsers.js maps each tool's words to them).
// Browser: window.SecurityFindingState; Node: module.exports.
(function (root) {
  const SEVERITIES = ['critical', 'high', 'medium', 'low'];

  /** The state of finding `f` at `now`: fixed, accepted, new (first seen in the store's last run) or known. */
  function stateOf(f, state, now = new Date()) {
    const doneAt = f.filed?.doneAt;
    if (f.fixedAt || (doneAt && !(f.lastSeen > doneAt))) return 'fixed';
    if (f.accepted && Date.parse(f.accepted.until) > now.getTime()) return 'accepted';
    return f.firstRun && f.firstRun === state.lastRun ? 'new' : 'known';
  }

  /** Whether finding `f` is still open at `now` (new or known). */
  function isOpen(f, state, now = new Date()) {
    const s = stateOf(f, state, now);
    return s === 'new' || s === 'known';
  }

  const api = {
    SEVERITIES,
    isOpen,
    stateOf,
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SecurityFindingState = api;
})(typeof window !== 'undefined' ? window : globalThis);
