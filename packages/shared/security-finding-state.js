// @ts-check
// The state of a security finding (#154), moved down from packages/engine/domains/security/security-findings.js so
// the project panel's grades (#597, domains/project/project-grades.js) read the same rules without requiring the
// security module (security requires project: the module cycle may only shrink).
// - stateOf(f, store, now): fixed, accepted (until its date), new (first seen in the store's last run) or known;
// - isOpen(f, store, now): new or known, what is still to be done;
// - SEVERITIES: the severities, the worst first (security-parsers.js maps each tool's words to them);
//   severityRank(s): its place in SEVERITIES, an unknown one after them; bySeverity(a, b): the tab's order (the most
//   severe, then the highest CVSS, then the id);
// - isMalicious(f) (#159): a dependency with a MAL- id among its `ids`, removed and never upgraded;
// - PAUSED / isPaused(id, env): the temporarily disabled tools (the owner, 2026-12-06: their audit rules flood the tab
//   with false positives), outside a simulation (env.CRAFTORIO_SIMULATION_ONLY keeps every tool);
// - shownNow(f, env): whether the Security tab shows finding `f`: not when every tool that reports it is paused (a
//   review note, with no tool, is shown). The grades count only what the tab shows.
// Browser: window.SecurityFindingState; Node: module.exports.
(function (root) {
  const SEVERITIES = ['critical', 'high', 'medium', 'low'];

  /** The place of severity `s` in SEVERITIES (0 the worst), an unknown one after them. */
  const severityRank = (s) => { const i = SEVERITIES.indexOf(s); return i < 0 ? SEVERITIES.length : i; };

  /** The order the Security tab shows findings in: the most severe first, then the highest CVSS, then by id. */
  const bySeverity = (a, b) => severityRank(a.severity) - severityRank(b.severity) || (b.cvss || 0) - (a.cvss || 0) || String(a.id).localeCompare(String(b.id));

  /** #159: a dependency finding with a MAL- id (among its `ids`) is a malicious package (removed, never upgraded). */
  const isMalicious = (f) => f.kind === 'dependency' && (f.ids || []).some((id) => /^MAL-/i.test(String(id)));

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

  // Take a tool off this list to bring it back (security-tools.js lists it as `paused`, never run).
  const PAUSED = new Set([
    'semgrep',
    'zizmor',
  ]);
  // the simulation switch read as engine/simulation.js simulationOnly reads it (shared may not require it)
  const simulationOnly = (env) => /^(1|true|yes|on)$/i.test(String((env || {}).CRAFTORIO_SIMULATION_ONLY || '').trim());

  /** Whether tool `id` is temporarily disabled (PAUSED), outside a simulation (`env`: the process environment). */
  const isPaused = (id, env) => PAUSED.has(id) && !simulationOnly(env);

  /** Whether the Security tab shows finding `f`: not when only paused tools report it. */
  const shownNow = (f, env) => !(f.tools || []).length || !f.tools.every((id) => isPaused(id, env));

  const api = {
    PAUSED,
    SEVERITIES,
    bySeverity,
    isMalicious,
    isOpen,
    isPaused,
    severityRank,
    shownNow,
    stateOf,
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SecurityFindingState = api;
})(typeof window !== 'undefined' ? window : globalThis);
