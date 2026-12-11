// #573 No tests: ask, in chore and security too. Seams: the bundled workflows (loadWorkflow), the suite step's
// transitions (evalExpr) and their `set.tested` (render), as no-tests-ask-573.test.js does for feature and fix.
// With the workflow's default (ask), a project with no tests and test files with no known command stop at
// verify_failed; with no_tests: continue a Local run merges and records why it is not tested.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadWorkflow, evalExpr, render } = require('../../engine/workflow');

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const workflow = (name) => loadWorkflow(path.join(ROOT, 'workflows', `${name}.yaml`));

const NO_TESTS = { kind: 'suite', status: 'not_run', round: 1, failures: [], reason: 'the project has no tests' };
const NO_COMMAND = { kind: 'suite', status: 'not_run', no_command: true, round: 1, failures: [], reason: 'no test command' };

function route(name, output, noTests) {
  const wf = workflow(name);
  const step = wf.steps.find((s) => s.id === 'suite');
  const inputs = { mode: 'local', ci: 'pr', kind: 'code', base_branch: 'main', no_tests: noTests ?? wf.inputs.no_tests?.default };
  const ctx = { inputs, vars: {}, steps: { suite: { output } }, output };
  const tr = step.transitions.find((x) => x.when === undefined || evalExpr(x.when, ctx));
  return { goto: tr?.goto ?? null, tested: tr?.set?.tested !== undefined ? render(String(tr.set.tested), ctx) : null };
}

for (const name of ['chore', 'security']) {
  test(`#573 ${name}: by default a project with no tests stops at verify_failed to ask`, () => {
    assert.equal(route(name, NO_TESTS).goto, 'verify_failed');
  });

  test(`#573 ${name}: by default test files with no known command stop at verify_failed to ask too`, () => {
    assert.equal(route(name, NO_COMMAND).goto, 'verify_failed');
  });

  test(`#573 ${name}: with no_tests continue a Local run goes on, recorded as not tested`, () => {
    assert.deepEqual(route(name, NO_TESTS, 'continue'), { goto: 'push_main', tested: 'no tests' });
    assert.deepEqual(route(name, NO_COMMAND, 'continue'), { goto: 'push_main', tested: 'no test command' });
  });
}
