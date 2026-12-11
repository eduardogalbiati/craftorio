// #597: the state of a security finding, shared by the Security tab and the project panel's grades
// (packages/shared/security-finding-state.js): fixed, accepted until its date, new or known; open = new or known;
// the tab's order (severity, then CVSS, then id); a malicious package is a dependency with a MAL- id among its ids;
// a finding only paused tools report is hidden outside a simulation.
const test = require('node:test');
const assert = require('node:assert/strict');
const state = require('../security-finding-state');

const NOW = new Date('2026-12-10T12:00:00.000Z');
const store = { lastRun: 'run-2' };
const REAL = { CRAFTORIO_SIMULATION_ONLY: '' };

test('#597 stateOf: fixed, accepted until its date, new in the last run, else known', () => {
  assert.equal(state.stateOf({ fixedAt: '2026-12-01T00:00:00Z' }, store, NOW), 'fixed');
  assert.equal(state.stateOf({ filed: { doneAt: '2026-12-05' }, lastSeen: '2026-12-04' }, store, NOW), 'fixed');
  assert.equal(state.stateOf({ filed: { doneAt: '2026-12-05' }, lastSeen: '2026-12-06', firstRun: 'run-1' }, store, NOW), 'known', 'reported again after its issue was done');
  assert.equal(state.stateOf({ accepted: { until: '2027-01-01T00:00:00Z' } }, store, NOW), 'accepted');
  assert.equal(state.stateOf({ accepted: { until: '2026-12-01T00:00:00Z' }, firstRun: 'run-1' }, store, NOW), 'known', 'an accepted risk ends at its date');
  assert.equal(state.stateOf({ firstRun: 'run-2' }, store, NOW), 'new');
  assert.equal(state.stateOf({ firstRun: 'run-1' }, store, NOW), 'known');
});

test('#597 isOpen: only new and known findings are open', () => {
  assert.equal(state.isOpen({ firstRun: 'run-2' }, store, NOW), true);
  assert.equal(state.isOpen({ firstRun: 'run-1' }, store, NOW), true);
  assert.equal(state.isOpen({ fixedAt: '2026-12-01T00:00:00Z' }, store, NOW), false);
  assert.equal(state.isOpen({ accepted: { until: '2027-01-01T00:00:00Z' } }, store, NOW), false);
});

test('#597 bySeverity: the most severe first, then the highest CVSS, then the id; an unknown severity last', () => {
  const list = [
    { id: 'd', severity: 'weird' },
    { id: 'c', severity: 'low', cvss: 3 },
    { id: 'b', severity: 'high', cvss: 7.1 },
    { id: 'a', severity: 'high', cvss: 8.8 },
    { id: 'e', severity: 'high', cvss: 7.1 },
    { id: 'f', severity: 'critical' },
  ];
  assert.deepEqual([...list].sort(state.bySeverity).map((f) => f.id), ['f', 'a', 'b', 'e', 'c', 'd']);
  assert.deepEqual(state.SEVERITIES, ['critical', 'high', 'medium', 'low']);
  assert.equal(state.severityRank('critical'), 0);
  assert.equal(state.severityRank('nope'), 4);
});

test('#597 isMalicious: a dependency with a MAL- id among its ids, nothing else', () => {
  assert.equal(state.isMalicious({ kind: 'dependency', ids: ['GHSA-xxxx', 'MAL-2026-1'] }), true);
  assert.equal(state.isMalicious({ kind: 'dependency', ids: ['mal-2026-1'] }), true, 'any case');
  assert.equal(state.isMalicious({ kind: 'dependency', ids: ['GHSA-xxxx', 'CVE-2026-1'] }), false);
  assert.equal(state.isMalicious({ kind: 'dependency' }), false, 'no ids');
  assert.equal(state.isMalicious({ kind: 'code', ids: ['MAL-2026-1'] }), false, 'only a dependency');
});

test('#597 shownNow: a finding only paused tools report is hidden, except in a simulation', () => {
  const paused = [...state.PAUSED][0];
  assert.ok(paused, 'at least one paused tool');
  assert.equal(state.isPaused(paused, REAL), true);
  assert.equal(state.isPaused(paused, { CRAFTORIO_SIMULATION_ONLY: '1' }), false);
  assert.equal(state.isPaused('gitleaks', REAL), false);
  assert.equal(state.shownNow({ tools: [paused] }, REAL), false);
  assert.equal(state.shownNow({ tools: [paused] }, { CRAFTORIO_SIMULATION_ONLY: 'true' }), true);
  assert.equal(state.shownNow({ tools: [paused, 'gitleaks'] }, REAL), true, 'another tool still reports it');
  assert.equal(state.shownNow({ tools: [] }, REAL), true, 'a review note, with no tool');
});
