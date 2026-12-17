// #1078: a captured UI change gets one UI review, whatever checks run between developer_screenshots and
// code_review. The real workflows/feature.yaml is walked from develop: each step's transitions in order, each
// rendered `set` carried forward, as the engine does. The state that makes a UI review due is never written here:
// only the steps' answers are. code_review reaches the real WorkflowRun.runFanOut with the agents' turns stubbed,
// so the test counts the UI reviewer's calls. No run, no model.
require('../../domains/run').useRunComposition(); // the template filters of the run's domains
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { WorkflowRun, loadWorkflow, evalExpr, render } = require('../../engine/workflow');

const wf = loadWorkflow(path.join(__dirname, '..', '..', '..', '..', 'workflows', 'feature.yaml'));
const DEFAULTS = Object.fromEntries(Object.entries(wf.inputs).filter(([, v]) => v && typeof v === 'object' && 'default' in v).map(([k, v]) => [k, v.default]));
const RULES = { check_command: 'npm run check' };
const DOCS = { task: 'Change the card\n\n## Expected files\n\n- `docs/card.md`: the new card\n' };
const MACHINE = ['rule_check', 'docs_check', 'secret_scan', 'commit_check', 'dependency_check'];

const SCREEN = { name: 'card', caption: 'The card', args: ['--view', 'card'] };
const developed = (extra) => ({ committed: true, branch: 'feat', summary: 's', left_out: [], issues: [], files_changed: ['engine/run.js'], screenshots: [], ...extra });
const UI = developed({ files_changed: ['web/card.html'], screenshots: [SCREEN] });
const BACKEND = developed();
const SEEN = developed({ committed: false, files_changed: [], screenshots: [] }); // looked at its screenshots, changed nothing
const APPROVED = { verdict: 'approved', findings: [] };
const CHANGES = { verdict: 'changes_requested', findings: [{ severity: 'major', file: 'web/card.html', line: 1, message: 'm' }] };

/**
 * Walks the workflow from develop until it leaves the steps up to the review.
 * @param {any} t
 * @param {{ inputs?: any, mockups?: any[], answers: Record<string, any[]> }} run `answers`: what each visit of a step
 *   answers, in order (code_review: the reviewer's); a check with no answer left passes
 * @returns {Promise<{ route: string[], reviews: { agents: string[], skipped: string[] }[] }>}
 */
async function walk(t, { inputs = {}, mockups = [], answers }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-review-routes-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const left = Object.fromEntries(Object.entries(answers).map(([id, list]) => [id, [...list]]));
  const route = [];
  const reviews = [];
  const ctx = {
    inputs: { ...DEFAULTS, task: 'Change the card', base_branch: 'main', check_command: 'off', screenshots: 'changed', ui_folders: ['web/'], e2e_tests: 'off', ...inputs },
    vars: {}, worktree_dir: dir, run_dir: dir, issue_mockups: mockups, previous_step: null,
    steps: Object.fromEntries(wf.steps.map((s) => [s.id, { visits: 0 }])),
  };
  const answerOf = async (step) => {
    const given = left[step.id]?.shift();
    if (step.id === 'code_review') {
      const agents = [];
      const run = Object.assign(Object.create(WorkflowRun.prototype), {
        ctx, abort: new AbortController(), emitEvent() {},
        runAgentStep: async (_step, _st, name) => { agents.push(name); return name === 'ui_reviewer' ? { ui_findings: [] } : given; },
      });
      const output = await run.runFanOut(step, ctx.steps[step.id]);
      reviews.push({ agents, skipped: output.skipped || [] });
      return output;
    }
    if (step.id === 'developer_screenshots') {
      const screenshots = ctx.steps.develop.output.screenshots;
      return { kind: 'screenshots', taken: screenshots.length, screenshots, message: `Took ${screenshots.length}.` };
    }
    return given || { status: 'pass' };
  };
  const covered = ['develop', 'developer_screenshots', ...MACHINE, 'code_review'];
  for (let id = 'develop'; covered.includes(id);) {
    assert.ok(route.length < 60, `the walk does not end: ${route.join(' > ')}`);
    assert.ok(!['develop', 'code_review'].includes(id) || left[id]?.length, `no answer left for ${id}: ${route.join(' > ')}`);
    const step = wf.steps.find((s) => s.id === id);
    const st = ctx.steps[id];
    st.visits++;
    route.push(id);
    const output = st.output = await answerOf(step);
    const scope = { ...ctx, output };
    const tr = step.transitions.find((x) => evalExpr(x.when, scope));
    assert.ok(tr, `no transition of ${id} matches`);
    const set = Object.entries(tr.set || {}).map(([k, v]) => [k, typeof v === 'string' ? render(v, scope).trim() : v]);
    Object.assign(ctx.vars, Object.fromEntries(set));
    ctx.previous_step = id;
    id = tr.goto;
  }
  return { route, reviews };
}
const BOTH_REVIEW = { agents: ['reviewer', 'ui_reviewer'], skipped: ['second_reviewer'] };
const CODE_ONLY = { agents: ['reviewer'], skipped: ['second_reviewer', 'ui_reviewer'] };

for (const [name, inputs, checks] of [
  ['neither check', {}, []],
  ['rule_check only', RULES, ['rule_check']],
  ['docs_check only', DOCS, ['docs_check']],
  ['both checks', { ...RULES, ...DOCS }, ['rule_check', 'docs_check']],
]) {
  test(`#1078 a captured UI change is UI-reviewed once: ${name}`, async (t) => {
    const { route, reviews } = await walk(t, { inputs, answers: { develop: [UI], code_review: [APPROVED] } });
    assert.deepEqual(route, ['develop', 'developer_screenshots', ...checks, 'secret_scan', 'commit_check', 'dependency_check', 'code_review']);
    assert.deepEqual(reviews, [BOTH_REVIEW]);
  });
}

test('#1078 the route of #922 (capture, self-check, capture, both checks, review, UI fix) has one UI review per code review', async (t) => {
  const { route, reviews } = await walk(t, {
    inputs: { ...RULES, ...DOCS }, mockups: [{ file: 'card.html', ref: 'card.html' }],
    answers: { develop: [UI, UI, UI], code_review: [CHANGES, APPROVED] },
  });
  assert.equal(route.filter((id) => id === 'developer_screenshots').length, 3);
  assert.deepEqual(reviews, [BOTH_REVIEW, BOTH_REVIEW]);
});

test('#1078 the self-check that changes nothing keeps the UI review', async (t) => {
  const { reviews } = await walk(t, { mockups: [{ file: 'card.html', ref: 'card.html' }], answers: { develop: [UI, { ...SEEN, screenshots: [SCREEN] }], code_review: [APPROVED] } });
  assert.deepEqual(reviews, [BOTH_REVIEW]);
});

for (const [check, output] of [
  ['rule_check', { status: 'fail', failure_kind: 'code' }],
  ['docs_check', { status: 'missing' }],
  ['secret_scan', { status: 'fail' }],
  ['commit_check', { status: 'fail' }],
  ['dependency_check', { status: 'fail' }],
]) {
  test(`#1078 a correction with no UI file that ${check} asks for keeps the pending UI review`, async (t) => {
    const { route, reviews } = await walk(t, { inputs: { ...RULES, ...DOCS }, answers: { develop: [UI, BACKEND], [check]: [output], code_review: [APPROVED] } });
    assert.equal(route.filter((id) => id === 'develop').length, 2, `${check} sends the work back once`);
    assert.equal(route.filter((id) => id === 'developer_screenshots').length, 1, 'the correction is not captured');
    assert.deepEqual(reviews, [BOTH_REVIEW]);
  });
}

test('#1078 a backend-only change has no UI review', async (t) => {
  const { route, reviews } = await walk(t, { inputs: { ...RULES, ...DOCS }, answers: { develop: [BACKEND], code_review: [APPROVED] } });
  assert.equal(route.includes('developer_screenshots'), false);
  assert.deepEqual(reviews, [CODE_ONLY]);
});

test('#1078 a backend-only fix round after the UI review does not repeat it', async (t) => {
  const { reviews } = await walk(t, { answers: { develop: [UI, BACKEND], code_review: [CHANGES, APPROVED] } });
  assert.deepEqual(reviews, [BOTH_REVIEW, CODE_ONLY]);
});
