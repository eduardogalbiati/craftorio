// #598 The probe: the bundled workflow workflows/probe.yaml, read through the engine's loader (loadWorkflow,
// which validates it). Acceptance tests written before the workflow exists; no run is started.
//
// The shape these tests assume (the issue: "no engine path of its own", what the engine lacks is made as
// steps other workflows may use):
// - three new machine step types, in MACHINE_STEP_TYPES (engine/run/field-rules.js):
//   `throwaway_copy` (the copy that is thrown away), `break_on_purpose` (one thing broken in the copy) and
//   `probe_report` (the report, the run's result, kept for the project);
// - the copy comes first: no check or suite runs before it;
// - it merges and pushes nothing to the base (no `merge:` transition, no push_base step);
// - a mistake is a discovery: nothing before the report ends the run (`goto: end` only from the report on);
// - the pull request only if allowed: a boolean input about the pull request, off by default, read by a
//   transition (`inputs.<name>` in a `when`);
// - the guard: a human_approval gate before the suite that speaks of the database or service the tests
//   point to;
// - an `outputs:` contract that names the report.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadWorkflow } = require('../../engine/workflow');
const { tempWorkflow } = require('../engine-helpers');

const FILE = path.join(__dirname, '..', '..', '..', '..', 'workflows', 'probe.yaml');
const load = () => loadWorkflow(FILE);
const NEW_TYPES = ['break_on_purpose', 'probe_report', 'throwaway_copy'];
const indexOfType = (wf, type) => wf.steps.findIndex((s) => s.type === type);

test('#598 workflows/probe.yaml exists, loads with the engine\'s loader and is named probe', () => {
  assert.equal(fs.existsSync(FILE), true, 'workflows/probe.yaml');
  const wf = load();
  assert.equal(wf.name, 'probe');
  assert.ok(Array.isArray(wf.steps) && wf.steps.length > 0, 'it has steps');
});

test('#598 the copy, the break and the report are machine step types any workflow may use', () => {
  const { MACHINE_STEP_TYPES } = require('../../engine/run/field-rules');
  for (const type of NEW_TYPES) assert.equal(MACHINE_STEP_TYPES.includes(type), true, `${type} in MACHINE_STEP_TYPES`);
});

test('#598 another workflow may use the throwaway copy and the report steps', (t) => {
  const { file } = tempWorkflow(t, [
    'workflow:',
    '  name: other',
    '  version: 1',
    '  description: uses the probe\'s steps',
    'agents: {}',
    'steps:',
    '  - id: copy',
    '    type: throwaway_copy',
    '    transitions:',
    '      - when: "true"',
    '        goto: report',
    '  - id: report',
    '    type: probe_report',
    '    transitions:',
    '      - when: "true"',
    '        goto: end',
    '',
  ].join('\n'));
  const wf = loadWorkflow(file);
  assert.deepEqual(wf.steps.map((s) => s.type), ['throwaway_copy', 'probe_report']);
});

test('#598 probe: the throwaway copy comes before every check, build and test, then a break and a report', () => {
  const wf = load();
  const copy = indexOfType(wf, 'throwaway_copy');
  assert.notEqual(copy, -1, 'a throwaway_copy step');
  const suite = indexOfType(wf, 'suite');
  assert.notEqual(suite, -1, 'a suite step (the project\'s tests as they are)');
  const commandSteps = wf.steps.map((s, i) => ({ s, i })).filter(({ s }) => ['check', 'suite', 'format_check', 'dependency_check'].includes(s.type));
  assert.ok(commandSteps.length >= 2, 'install / build / checks steps besides the suite');
  for (const { s, i } of commandSteps) assert.ok(i > copy, `${s.id} runs after the copy`);
  const brk = indexOfType(wf, 'break_on_purpose');
  assert.ok(brk > copy, 'a break_on_purpose step, in the copy');
  const report = indexOfType(wf, 'probe_report');
  assert.ok(report > brk && report > suite, 'the report comes after the break and the suite');
});

test('#598 probe merges nothing and pushes nothing to the base', () => {
  const wf = load();
  const merges = wf.steps.flatMap((s) => (s.transitions || []).filter((tr) => tr.merge).map(() => s.id));
  assert.deepEqual(merges, [], 'no merge: transition');
  assert.equal(indexOfType(wf, 'push_base'), -1, 'no push_base step');
});

test('#598 probe: a mistake is a discovery, nothing before the report ends the run', () => {
  const wf = load();
  const report = indexOfType(wf, 'probe_report');
  assert.notEqual(report, -1, 'a probe_report step');
  const early = wf.steps.slice(0, report).flatMap((s) => (s.transitions || []).filter((tr) => tr.goto === 'end').map(() => s.id));
  assert.deepEqual(early, [], 'no step before the report goes to end');
});

test('#598 probe: a pull request only when allowed (a boolean input, off by default, read by a transition)', () => {
  const wf = load();
  const entries = Object.entries(wf.inputs || {}).filter(([name, def]) => /pr|pull/i.test(name) && def?.type === 'boolean');
  assert.equal(entries.length, 1, `one boolean input about the pull request; inputs: ${JSON.stringify(Object.keys(wf.inputs || {}))}`);
  const [name, def] = entries[0];
  assert.notEqual(def.default, true, 'off unless the person allows it');
  const reads = wf.steps.some((s) => (s.transitions || []).some((tr) => String(tr.when || '').includes(`inputs.${name}`)));
  assert.equal(reads, true, `a transition reads inputs.${name}`);
});

test('#598 probe: a guard gate before the suite asks about a database or service that is not a test one', () => {
  const wf = load();
  const suite = indexOfType(wf, 'suite');
  const gates = wf.steps.slice(0, Math.max(suite, 0)).filter((s) => s.type === 'human_approval');
  assert.ok(gates.length > 0, 'a human_approval gate before the suite');
  assert.ok(gates.some((g) => /database|service/i.test(String(g.message || ''))), 'its message names the database or service');
});

test('#598 probe: its outputs contract names the report', () => {
  const text = fs.readFileSync(FILE, 'utf8');
  const wf = load();
  assert.match(text, /^outputs:/m, 'an outputs: contract');
  assert.match(JSON.stringify(wf.outputs || {}), /report/i, 'the report is the run\'s result');
});
