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

test('#598 probe merges nothing, pushes nothing to the base, publishes and deploys nothing', () => {
  const wf = load();
  const merges = wf.steps.flatMap((s) => (s.transitions || []).filter((tr) => tr.merge || tr.ship).map(() => s.id));
  assert.deepEqual(merges, [], 'no merge: or ship: transition');
  const publishing = wf.steps.filter((s) => ['push_base', 'push_docs', 'record_release', 'release_version', 'release_notes'].includes(s.type)).map((s) => s.id);
  assert.deepEqual(publishing, [], 'no step that pushes the base or publishes a release');
});

// ---- the routing, walked through the engine's own condition evaluator (no run is started) -----------------
// The design (craftorio-docs intents/2026-12-10-project-import/assets/sonda.md): at most 3 tries for each step,
// then "could not" and it goes on; a red suite from the start still gets the break (it counts only if a new test
// fails); no tests: the tests and the break are skipped and said. A walk starts at the step displayed "Install",
// with `answer(step, visit)` giving each step's output (an agent's answer or a machine step's result), and follows
// the first transition whose `when` holds (a step's `skip:` first), applying its `set:`, until the report.
function walk(wf, inputs, answer) {
  const { evalExpr, render, stepSkip } = require('../../engine/run/templates');
  const byId = new Map(wf.steps.map((s) => [s.id, s]));
  const start = wf.steps.find((s) => /^install/i.test(String(s.display || s.id)));
  assert.ok(start, 'a step displayed Install');
  const scope = { inputs, vars: {}, steps: {} };
  const visits = {};
  const path = [];
  let step = start;
  for (let guard = 0; guard < 60 && step; guard++) {
    if (step.type === 'probe_report') { path.push(step.id); return { path, visits, reachedReport: true }; }
    const skipped = stepSkip(step, scope);
    if (skipped) { step = byId.get(skipped.goto); continue; }
    visits[step.id] = (visits[step.id] || 0) + 1;
    path.push(step.id);
    const output = answer(step, visits[step.id]);
    scope.steps[step.id] = { output };
    const here = { ...scope, output };
    const tr = (step.transitions || []).find((t) => evalExpr(t.when, here));
    if (!tr || tr.goto === 'end') return { path, visits, reachedReport: false };
    for (const [k, v] of Object.entries(tr.set || {})) scope.vars[k] = typeof v === 'string' ? render(v, here) : v;
    step = byId.get(tr.goto);
  }
  return { path, visits, reachedReport: false };
}
const INPUTS = { install_command: 'npm ci', build_command: 'npm run build', check_command: 'npm run lint', test_command: 'npm test', open_pr: false };
const agentAnswer = { status: 'pass', branch: 'probe/x', summary: 'done', commands: [], command: 'npm install --force', reason: 'the lockfile is old' };
const isAgent = (s) => !!s.agent;

test('#598 probe: a step that keeps failing is tried at most three times, then the probe goes on to the report', () => {
  const wf = load();
  const result = walk(wf, INPUTS, (s) => {
    if (isAgent(s)) return agentAnswer;
    if (/^install/i.test(String(s.display || s.id))) return { status: 'fail', failure_kind: 'environment', message: 'npm ERR! code ERESOLVE' };
    if (s.type === 'break_on_purpose') return { status: 'pass', file: 'src/math.js', description: 'a + b became a - b' };
    return { status: 'pass' };
  });
  const install = wf.steps.find((s) => /^install/i.test(String(s.display || s.id))).id;
  assert.equal(result.visits[install], 3, `install tried 3 times; path: ${result.path.join(' > ')}`);
  assert.equal(result.reachedReport, true, `the report is reached; path: ${result.path.join(' > ')}`);
});

test('#598 probe: a red suite from the start is what was already broken, and the break still runs', () => {
  const wf = load();
  const result = walk(wf, INPUTS, (s) => {
    if (isAgent(s)) return agentAnswer;
    if (s.type === 'suite') return { status: 'fail', failure_kind: 'tests', failed: ['cart totals rounds down'] };
    if (s.type === 'break_on_purpose') return { status: 'pass', file: 'src/math.js', description: 'a + b became a - b' };
    return { status: 'pass' };
  });
  const brk = wf.steps.find((s) => s.type === 'break_on_purpose').id;
  assert.equal(result.visits[brk], 1, `the break runs once; path: ${result.path.join(' > ')}`);
  assert.equal(result.reachedReport, true, `path: ${result.path.join(' > ')}`);
});

test('#598 probe: no tests, the break on purpose is skipped and the probe goes on to the report', () => {
  const wf = load();
  const result = walk(wf, { ...INPUTS, test_command: '' }, (s) => {
    // the Oracle sees no test command worth trying in a project without tests
    if (isAgent(s)) return { ...agentAnswer, command: '', reason: 'the project has no tests' };
    if (s.type === 'suite') return { status: 'not_run', no_command: true };
    return { status: 'pass' };
  });
  const brk = wf.steps.find((s) => s.type === 'break_on_purpose').id;
  assert.equal(result.visits[brk] || 0, 0, `no break without tests; path: ${result.path.join(' > ')}`);
  assert.equal(result.reachedReport, true, `path: ${result.path.join(' > ')}`);
});

test('#598 probe: without the pull request allowed, no pull request step runs', () => {
  const wf = load();
  const result = walk(wf, INPUTS, (s) => (isAgent(s) ? agentAnswer : s.type === 'break_on_purpose' ? { status: 'pass', file: 'src/math.js', description: 'x' } : { status: 'pass' }));
  const prSteps = wf.steps.filter((s) => /pull request|pull_request|\bpr\b/i.test(`${s.id} ${s.display || ''}`)).map((s) => s.id);
  assert.ok(prSteps.length > 0, 'a pull request step exists');
  assert.deepEqual(prSteps.filter((id) => result.visits[id]), [], `path: ${result.path.join(' > ')}`);
  assert.equal(result.reachedReport, true);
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
