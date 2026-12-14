// #839 exercises the signed-plan channels with a real mock WorkflowRun and an isolated local backlog.
require('../../domains/run').useRunComposition();
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');
const { WorkflowRun } = require('../../engine/workflow');
const { readLocalIssues } = require('../../domains/backlog/local-backlog');
const issueFiling = require('../../domains/backlog/issue-filing');
const { readRoadmap } = require('../../domains/roadmap/roadmap');
const { preflight } = require('../../domains/usage/usage');
const { layout } = require('../../domains/workspace');
const docs = require('../../fronts/plan/channels/docs');
const signoff = require('../../fronts/plan/channels/plan-signoff');
const { BUNDLED_WORKFLOWS_DIR, gitOut } = require('../../service/common');
const { repoFromTemplate } = require('../helpers/git-fixture');

const PROJECT = 'reporting';
const ITEM = 'monthly-reports';
const onPlan = { projectId: PROJECT, item: ITEM };
const WORKFLOW = path.join(BUNDLED_WORKFLOWS_DIR, 'write-doc.yaml');

const baseIssue = (key, title, file, requirement) => ({
  key, title, complexity: 2, impact: 3, labels: ['enhancement', 'area:reports'], requirements: [requirement], depends_on: [],
  expected_files: [{ path: file, certainty: 'existing' }],
  body: `${requirement}. Report readers can inspect the monthly data.\n\n## Expected files\n\n## Tasks\n\n- [ ] Verify the report contract.`,
});

function stagedDraft() {
  const screen = baseIssue('reports-screen', 'Open the monthly report', 'src/reports.js', 'R2');
  screen.depends_on = ['reports-contract'];
  screen.expected_files = [{ path: 'src/reports.js', certainty: 'certain' }, { path: 'src/guessed-adapter.js', certainty: 'uncertain' }];
  screen.body = screen.body.replace('## Expected files', '## Expected files\n\n- `src/guessed-adapter.js`');
  screen.provisional = { dependency: 'reports-contract', creates: 'the reports API' };
  return {
    stages: [
      { phase: 'base', name: 'Report foundation', issues: [baseIssue('reports-contract', 'Plan: Define the reports API', 'src/app.js', 'R1'), baseIssue('reports-settings', 'Set a retention policy', 'src/settings.js', 'R1')] },
      { phase: 'surfaces', name: 'Reports surface', issues: [screen] },
    ],
    questions: [{ question: 'Which month opens first?', recommendation: 'Open the latest complete month.', alternatives: ['Open the current month with partial results.'], issues: ['reports-screen'] }],
  };
}

function setup(t, { answer = stagedDraft(), failAgent = false, parallel = 2, status = 'accepted' } = {}) {
  const env = { simulation: process.env.CRAFTORIO_SIMULATION_ONLY, delay: process.env.CRAFTORIO_MOCK_DELAY_SCALE };
  process.env.CRAFTORIO_SIMULATION_ONLY = '1';
  process.env.CRAFTORIO_MOCK_DELAY_SCALE = '0.01';
  t.after(() => {
    if (env.simulation === undefined) delete process.env.CRAFTORIO_SIMULATION_ONLY;
    else process.env.CRAFTORIO_SIMULATION_ONLY = env.simulation;
    if (env.delay === undefined) delete process.env.CRAFTORIO_MOCK_DELAY_SCALE;
    else process.env.CRAFTORIO_MOCK_DELAY_SCALE = env.delay;
  });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plan-issues-839-'));
  const ws = layout(root);
  const folder = repoFromTemplate(t);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const dir of [ws.projects, ws.runs, ws.skills]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(ws.projects, `${PROJECT}.json`), JSON.stringify({ name: 'Reporting', folder, runDefaults: { base_branch: 'main' } }));
  const itemDir = path.join(folder, 'docs', 'work', ITEM);
  fs.mkdirSync(itemDir, { recursive: true });
  fs.writeFileSync(path.join(folder, 'src', 'settings.js'), 'module.exports = {};\n');
  const documents = {
    intent: ['accepted', '## Problem\n\nReaders need monthly reports.'],
    spec: ['signed off', '## Requirements\n\n**R1. Report data.**\n\n- **R2. Report screen.**\n\n**R3. Export support.**\n\n## Design\n\nA report list.'],
    plan: [status, '## Order of work\n\n1. Add the report contract.\n2. Add the report screen.'],
  };
  for (const [doc, [state, body]] of Object.entries(documents)) {
    fs.writeFileSync(path.join(itemDir, `${doc}.md`), `---\ntitle: Monthly reports\nstatus: ${state}\n---\n\n# Monthly reports\n\n${body}\n`);
  }
  const active = new Map();
  const events = new EventEmitter();
  const starts = [];
  const trace = [];
  const ctx = {
    ws, active, events, runSlots: () => ({ max: parallel }),
    startWorkflowRun: async ({ file, inputs, mock, projectId, onFinished }) => {
      assert.equal(mock, true);
      assert.equal(projectId, PROJECT);
      starts.push({ file, inputs });
      if (failAgent) throw new Error('The configured model is unavailable.');
      // The simulated workflow validates the same schema as a model turn. Remove the intentionally
      // unsafe file marker before the turn: the domain validator is tested separately below.
      const structured = structuredClone(answer);
      for (const stage of structured.stages) for (const issue of stage.issues) {
        issue.expected_files = issue.expected_files.filter((entry) => entry.certainty !== 'uncertain');
      }
      const run = new WorkflowRun({ file, inputs, mock, runsDir: ws.runs, skillsDirs: [ws.skills], projectId, mockSequences: { answers: { plan_to_issues: [structured] } } });
      active.set(run.runId, run);
      run.on('event', (event) => {
        trace.push(event);
        events.emit('run:event', event);
        if (event.type === 'workflow.finished') { active.delete(run.runId); onFinished(event); }
      });
      void run.start();
      return { runId: run.runId };
    },
  };
  const channels = [...docs(ctx), ...signoff(ctx)];
  const call = (name, args = {}) => channels.find((entry) => entry.channel === name).fn({ ...onPlan, ...args });
  const start = () => call('docs:refine-plan-issues');
  const progress = () => call('docs:plan-issue-progress');
  const local = () => readLocalIssues(ws.backlog, PROJECT) || [];
  const roadmap = () => readRoadmap(ws.backlog, PROJECT);
  return { start, progress, local, call, roadmap, starts, trace, ws, folder };
}

async function afterFiling(service) {
  for (let remaining = 200; remaining > 0; remaining -= 1) {
    const state = service.progress();
    if (['done', 'fallback', 'error'].includes(state?.state)) return state;
    await delay(15);
  }
  assert.fail(`Issue creation did not settle: ${JSON.stringify(service.progress())}`);
}

test('#839 mock workflow files staged issues with traceable coverage, assumptions and dependencies', async (t) => {
  const service = setup(t);
  assert.equal(service.start().state, 'starting');
  assert.equal(service.start().state, 'starting');
  const done = await afterFiling(service);
  assert.equal(done.state, 'done', done.error);
  assert.equal(service.starts.length, 1);
  assert.equal(service.starts[0].file, WORKFLOW);
  const context = JSON.parse(service.starts[0].inputs.plan_issue_context);
  assert.match(context.intent, /Readers need monthly reports/);
  assert.match(context.spec, /Export support/);
  assert.match(context.plan, /Add the report contract/);
  assert.deepEqual(service.trace.filter((event) => event.type === 'step.started').map((event) => event.step_id), ['plan_to_issues']);
  assert.ok(!service.trace.some((event) => event.type === 'approval.requested'));
  const { result } = done.record;
  const [epic, contract, settings, screen] = service.local().sort((a, b) => a.number - b.number);
  assert.deepEqual(result.created.map((issue) => issue.number), [contract.number, settings.number, screen.number]);
  assert.deepEqual(result.stages.map((stage) => stage.name), ['Report foundation', 'Reports surface']);
  assert.ok([contract, settings, screen].every((issue) => issue.parent === epic.number));
  assert.equal(contract.title, 'Define the reports API');
  assert.deepEqual(screen.labels.map((label) => label.name), ['enhancement', 'area:reports', 'complexity:2', 'impact:3', 'refine-on-pull']);
  assert.ok(!contract.labels.some((label) => label.name === 'refine-on-pull'));
  assert.match(screen.body, new RegExp(`^Technical part provisional: refine when #${contract.number} lands \\(it creates the reports API\\)\\.`));
  assert.match(screen.body, new RegExp(`## Depends on\\s+- #${contract.number}`));
  assert.match(contract.body, new RegExp(`## Blocks\\s+- #${screen.number}`));
  assert.match(screen.body, /## Assumptions[\s\S]+Which month opens first\?[\s\S]+Open the latest complete month/);
  assert.ok(!screen.body.includes('guessed-adapter.js'));
  const sha = gitOut(service.folder, ['rev-parse', 'HEAD']);
  for (const issue of [epic, contract, settings, screen]) assert.match(issue.body, new RegExp(`Refined against the code on \\d{4}-\\d{2}-\\d{2} \\(main ${sha}\\)$`));
  assert.equal(result.assumptions[0].issues[0].number, screen.number);
  assert.deepEqual(result.coverage.map(({ requirement, issues }) => [requirement, issues.map((issue) => issue.number)]), [['R1', [contract.number, settings.number]], ['R2', [screen.number]], ['R3', []]]);
  assert.equal(service.start().state, 'done');
  assert.equal(service.local().length, 4);
  const placed = await service.call('docs:place-issues');
  assert.deepEqual(placed.result.stage.stages.map((stage) => stage.number), [1, 2]);
  assert.deepEqual(service.roadmap().stages.map((stage) => stage.items.length), [2, 1]);
  await service.call('docs:place-issues');
  assert.equal(service.roadmap().stages.length, 2);
});

test('#839 an interrupted filing retries the stable key from the saved draft without another workflow', async (t) => {
  const service = setup(t);
  const create = issueFiling.create;
  let failed = false;
  t.mock.method(issueFiling, 'create', async (input) => {
    const created = await create(input);
    if (!failed && input.key.endsWith('/reports-settings')) {
      failed = true;
      throw new Error('Interrupted before remembering an issue number.');
    }
    return created;
  });
  service.start();
  const broken = await afterFiling(service);
  assert.equal(broken.state, 'error');
  assert.match(broken.error, /Interrupted/);
  const before = Object.fromEntries(service.local().map((issue) => [issue.key, issue.number]));
  assert.equal(Object.keys(before).length, 3);
  assert.equal(service.start().state, 'filing');
  const done = await afterFiling(service);
  assert.equal(done.state, 'done', done.error);
  assert.equal(service.starts.length, 1);
  assert.equal(service.local().length, 4);
  for (const issue of service.local().filter((issue) => Object.hasOwn(before, issue.key))) assert.equal(issue.number, before[issue.key]);
});

test('#839 a sequential project places only one issue in each stage', async (t) => {
  const service = setup(t, { parallel: 1 });
  service.start();
  const done = await afterFiling(service);
  assert.equal(done.state, 'done', done.error);
  const placed = await service.call('docs:place-issues');
  assert.deepEqual(placed.result.stage.stages.map((stage) => stage.number), [1, 2, 3]);
  assert.deepEqual(service.roadmap().stages.map((stage) => stage.items.length), [1, 1, 1]);
});

test('#839 overlapping work in the same stage is rejected before any issue is written', async (t) => {
  const answer = stagedDraft();
  answer.stages[0].issues[1].expected_files = [{ path: 'src/app.js', certainty: 'existing' }];
  const service = setup(t, { answer });
  service.start();
  const state = await afterFiling(service);
  assert.equal(state.state, 'fallback');
  assert.match(state.error, /src\/app\.js/i);
  assert.deepEqual(service.local(), []);
});

test('#839 a failed agent offers the mechanical fallback without creating an epic', async (t) => {
  const service = setup(t, { failAgent: true });
  service.start();
  const state = await afterFiling(service);
  assert.deepEqual(state, { state: 'fallback', count: 0, total: 0, error: 'The configured model is unavailable.' });
  assert.deepEqual(service.local(), []);
  const recorded = await service.call('docs:signoff-created', { created: [{ number: 2, title: 'Mechanical step' }], epic: { number: 1, title: 'Plan' } });
  assert.equal(recorded.result.unrefined, true);
  assert.equal(service.start().state, 'done');
});

test('#839 an unsigned plan never starts refinement', (t) => {
  const service = setup(t, { status: 'draft' });
  assert.throws(service.start, /Sign off the plan/);
  assert.equal(service.starts.length, 0);
  assert.deepEqual(service.local(), []);
});

test('#839 the ordinary write-doc entry and CLI checks are preserved', (t) => {
  const service = setup(t);
  const common = { file: WORKFLOW, mock: true, runsDir: service.ws.runs, bundledWorkflow: true };
  const ordinary = new WorkflowRun({ ...common, inputs: { prompt: 'Write a plan', writers: '5' } });
  const refining = new WorkflowRun({ ...common, inputs: { refine_plan: true, writers: '5', item: ITEM, project_path: service.folder, base_branch: 'main' } });
  assert.equal(ordinary.startStepId(), 'scope');
  assert.equal(refining.startStepId(), 'plan_to_issues');
  assert.equal(ordinary.worktreeDependencies(), true);
  assert.equal(refining.worktreeDependencies(), false);
  assert.deepEqual(refining.wf.agents.issue_refiner.capabilities, { tools: ['read'], web: false });
  const installed = (command) => command === 'claude';
  assert.deepEqual(preflight(refining.wf, {}, installed, refining.inputs, { home: service.ws.root }), []);
  assert.ok(preflight(ordinary.wf, {}, installed, ordinary.inputs, { home: service.ws.root }).some((message) => /codex/i.test(message)));
  const codex = new WorkflowRun({ ...common, inputs: refining.inputs, orchestrator: 'codex' });
  assert.equal(codex.wf.agents.issue_refiner.model, 'gpt-6.2-astra');
});
