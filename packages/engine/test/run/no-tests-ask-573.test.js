// #573 No tests: ask. Acceptance tests written before the code.
//
// Seams: the bundled workflows (loadWorkflow), the suite step's transitions (evalExpr) and the gate's texts (render),
// as suite-no-tests-71.test.js does. Contract chosen here:
// - `no_tests` defaults to `ask` in every workflow that has it (feature, fix, chore, security);
// - with the default, a project with no tests and a project with test files but no known command both stop at the
//   gate (feature: test_failed, fix: verify_failed) instead of going on;
// - the feature gate for test files with no known command says nothing was tested and what continuing means
//   (reported as not tested), never "not tested green" or that the suite still fails.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadWorkflow, evalExpr, render } = require('../../engine/workflow');

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const workflow = (name) => loadWorkflow(path.join(ROOT, 'workflows', `${name}.yaml`));
const FLOWS = { feature: 'test_failed', fix: 'verify_failed' };

const NO_TESTS = { kind: 'suite', status: 'not_run', round: 1, failures: [], reason: 'the project has no tests', message: 'The suite was not run: the project has no tests.' };
const NO_COMMAND = { kind: 'suite', status: 'not_run', no_command: true, round: 1, failures: [], reason: 'no test command', message: 'The suite was not run: no test command.' };

// the suite step's first matching transition, with the workflow's own default for no_tests
function route(name, output) {
  const wf = workflow(name);
  const step = wf.steps.find((s) => s.id === 'suite');
  const inputs = { e2e_tests: 'off', unit_tests: 'write_and_run', suite_red_outside_change: 'ask', mode: 'local', no_tests: wf.inputs.no_tests?.default };
  const ctx = { inputs, vars: {}, steps: { suite: { output } }, output };
  const tr = step.transitions.find((x) => x.when === undefined || evalExpr(x.when, ctx));
  return tr?.goto ?? null;
}

for (const name of ['feature', 'fix', 'chore', 'security']) {
  test(`#573 ${name}: the input no_tests defaults to ask`, () => {
    assert.equal(workflow(name).inputs.no_tests?.default, 'ask');
  });
}

for (const [name, gate] of Object.entries(FLOWS)) {
  test(`#573 ${name}: by default a project with no tests stops at ${gate} to ask`, () => {
    assert.equal(route(name, NO_TESTS), gate);
  });

  test(`#573 ${name}: by default test files with no known command to run them stop at ${gate} to ask too`, () => {
    assert.equal(route(name, NO_COMMAND), gate);
  });
}

test('#573 feature: the question for test files with no known command says nothing was tested and what continuing means', () => {
  const gate = workflow('feature').steps.find((s) => s.id === 'test_failed');
  const ctx = {
    inputs: { task: 'x', mode: 'local', base_branch: 'main', git_platform: 'gh', no_tests: 'ask' },
    vars: {}, run_dir: '/run', previous_step: 'suite',
    steps: { develop: { output: { branch: 'b', summary: 's' } }, suite: { output: NO_COMMAND, visits: 1 } },
  };
  const text = ['summary', 'message'].map((part) => render(gate[part], ctx)).join('\n');
  assert.match(text, /nothing (was |has been |is )?tested/i);
  assert.doesNotMatch(text, /still fails/i);
  const help = render(gate.choices.find((c) => c.id === 'continue').help, ctx);
  assert.match(help, /not tested/i);
  assert.doesNotMatch(help, /tested green/i);
});
