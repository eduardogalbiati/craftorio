// #611 fix.yaml's Remote/Fork urgent fix, read from the loaded workflow (fragments expanded) and its transitions
// evaluated with the engine's own expressions, no run: bring_pr refused with nothing to bring ends well, any other
// refusal ends partial naming the work branch; a first PR refused by a protected production branch ends failed with
// the platform's reason; bring_monitor's Fork fix round merges the original's work branch and never pushes to it.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadWorkflow } = require('../../engine/workflow');
const { evalExpr, render } = require('../../engine/run/templates');

const FIX = path.join(__dirname, '..', '..', '..', '..', 'workflows', 'fix.yaml');
const stepOf = (id) => {
  const s = loadWorkflow(FIX).steps.find((x) => x.id === id);
  assert.ok(s, `fix.yaml has a step ${id}`);
  return s;
};
const inputs = (more = {}) => ({ mode: 'remote', hotfix: true, base_branch: 'prod', production_branch: 'prod', work_branch: 'hml', issue: 'https://github.com/acme/widgets/issues/7', ...more });
// the first transition whose `when` holds for this output: the one the engine takes
function taken(step, output, inp = inputs()) {
  const scope = { output, inputs: inp, steps: {}, vars: {} };
  const tr = (step.transitions || []).find((x) => evalExpr(x.when, scope));
  assert.ok(tr, `a transition of ${step.id} matches ${JSON.stringify(output)}`);
  return { ...tr, rendered: render(tr.message || '', scope) };
}

test('#611 bring_pr refused because the work branch already has the fix ends the run well, saying nothing was brought', () => {
  const tr = taken(stepOf('bring_pr'), { pr_url: '', pr_number: 0, conflict: false, detail: 'pull request create failed: No commits between hml and fix/crash' });
  assert.equal(tr.goto, 'end');
  assert.equal(tr.status === undefined || tr.status === 'success', true, `status: ${tr.status}`);
  assert.match(tr.rendered, /hml/);
});

test('#611 bring_pr refused for another reason ends partial: production has the fix, the work branch is named', () => {
  const tr = taken(stepOf('bring_pr'), { pr_url: '', pr_number: 0, conflict: false, detail: 'HTTP 403: Resource not accessible by integration' });
  assert.equal(tr.goto, 'end');
  assert.equal(tr.status, 'partial');
  assert.match(tr.rendered, /hml/);
  assert.match(tr.rendered, /HTTP 403/, 'the platform\'s reason is told');
});

test('#611 bring_pr with a conflict goes on to bring_monitor and says nothing is forced', () => {
  const tr = taken(stepOf('bring_pr'), { pr_url: 'https://github.com/acme/widgets/pull/43', pr_number: 43, conflict: true, detail: 'a.txt' });
  assert.equal(tr.goto, 'bring_monitor');
  assert.match(tr.rendered, /conflict/i);
  assert.match(tr.rendered, /hml/);
});

for (const [name, detail] of [
  ['GitHub', "GraphQL: Protected branch 'prod' requires a pull request with 2 approvals (createPullRequest)"],
  ['GitLab', 'Error: 403 Forbidden - You are not allowed to create a merge request into the protected branch prod'],
]) {
  test(`#611 ${name}: a first PR the protected production branch refuses ends the run failed with the platform's reason`, () => {
    const tr = taken(stepOf('pr_open'), { pr_url: '', pr_number: 0, conflict: false, detail });
    assert.equal(tr.goto, 'end');
    assert.equal(tr.status, 'failed');
    assert.ok(tr.rendered.includes(detail), tr.rendered);
  });
}

test('#611 bring_monitor\'s fix round in Fork mode merges the original\'s work branch and never pushes to it nor to upstream', () => {
  const tr = stepOf('bring_monitor').transitions.find((x) => x.delegate);
  assert.ok(tr, 'bring_monitor has a fix round');
  const prompt = render(tr.delegate.prompt, { inputs: inputs({ mode: 'fork' }), steps: {}, vars: {}, run_branch: 'fix/crash', output: { url: 'https://github.com/acme/widgets/pull/43', fix_prompt: 'A merge conflict with hml.' } });
  assert.match(prompt, /git fetch upstream/);
  assert.match(prompt, /upstream\/hml/);
  assert.match(prompt, /never push to `hml`/);
  assert.doesNotMatch(prompt, /git push (-\S+ )*upstream/);
  assert.doesNotMatch(prompt, /--force[^\n]*hml/);
});

test('#611 bring_monitor\'s fix round in Remote mode merges origin\'s work branch', () => {
  const tr = stepOf('bring_monitor').transitions.find((x) => x.delegate);
  const prompt = render(tr.delegate.prompt, { inputs: inputs(), steps: {}, vars: {}, run_branch: 'fix/crash', output: { url: 'https://github.com/acme/widgets/pull/43', fix_prompt: 'A merge conflict with hml.' } });
  assert.match(prompt, /origin\/hml/);
  assert.doesNotMatch(prompt, /upstream/);
});
