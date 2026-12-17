// #1036 a Roadmap item whose refinement waits for the owner (failed, or a question) cannot start: it holds no file, so
// the next eligible item takes the free slot, whichever of the two is listed first.
// Seams: the area built from a small ctx, as roadmap-still-check-587.test.js, over real items (not simulated) of a
// project whose folder is a git repository. The platform's CLI is a stub at backlog.freshIssues' `exec`, the model turn
// at providers.runTurn and the run's start at ctx.startWorkflowRun (its run is put in ctx.active). Calls no model, no
// platform and starts no run.
const simulation = require('../../engine/simulation');
// service/issue-refresh.js takes simulationOnly as it loads: replaced first, so the refinement's hold applies
simulation.simulationOnly = () => false;
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { commit, git } = require('../worktree-helpers');
const providers = require('../../engine/providers');
const backlog = require('../../domains/backlog/backlog');
const projects = require('../../domains/project/projects');
const roadmaps = require('../../domains/roadmap/roadmap');
const { ISSUE_WORKFLOW, makeService, roadmapIssue, roadmapProject } = require('../service/helpers');

const REPO = 'https://github.com/o/r';
const STOPPED = 626; // its refinement waits for the owner
const ELIGIBLE = 618;
const SHARED = 'src/shared.js'; // no translation catalog: #618's disjoint keys never release it

/** A started Roadmap of one stage with real items `numbers`, in that order, all expecting SHARED; three free slots. */
async function setup(t, numbers, refresh) {
  const { service, api } = makeService(t);
  const ws = service.workspace();
  fs.writeFileSync(path.join(ws.workflows, 'fixture-issue.yaml'), ISSUE_WORKFLOW);
  const p = await roadmapProject(api, ws, t, [], 'refinement-1036');
  git(p.folder, 'init', '-q');
  fs.mkdirSync(path.join(p.folder, 'src'));
  commit(p.folder, SHARED, 'shared\n');
  projects.updateProject(ws.projects, p.id, { repo: REPO });

  const issues = numbers.map((n) => ({ ...roadmapIssue(n), body: `## Expected files\n- \`${SHARED}\`: change it\n` }));
  fs.writeFileSync(path.join(ws.backlog, `${p.id}.json`), JSON.stringify({ projectId: p.id, platform: 'github', repo: REPO, issues }));
  roadmaps.saveStages(ws.backlog, p.id, [
    { items: numbers.map((number) => ({ workflow: 'fixture-issue.yaml', number, mock: false, inputs: { mode: 'local' } })) },
  ], { issues });
  roadmaps.setState(ws.backlog, p.id, 'running', { simulated: false, stage: null });
  const stored = (number) => roadmaps.readRoadmap(ws.backlog, p.id).stages[0].items.find((x) => x.number === number);
  roadmaps.updateRoadmap(ws.backlog, p.id, (r) => {
    roadmaps.findItem(r, stored(STOPPED).id).issueRefresh = { key: 'checked', issueKey: STOPPED, ...refresh };
    return r;
  });

  const exec = async (cli, args) => {
    const found = issues.find((i) => args.includes(String(i.number)));
    assert.ok(cli === 'gh' && args[1] === 'view' && found, `an unexpected platform command: ${cli} ${args.join(' ')}`);
    return JSON.stringify({ ...found, state: 'OPEN' });
  };
  const { freshIssues } = backlog;
  t.mock.method(backlog, 'freshIssues', (options) => freshIssues({ ...options, exec }));
  const turns = [];
  t.mock.method(providers, 'runTurn', async ({ prompt }) => { turns.push(prompt); throw new Error('an unexpected model call'); });

  const active = new Map();
  const starts = [];
  const area = require('../../service/areas/roadmap')({
    ws,
    active,
    slotProblem: () => (active.size < 3 ? '' : 'All 3 slots are in use'),
    memoryHold: async () => '',
    budgetBlock: () => null,
    refillRoadmap: () => {},
    roadmapRelease: async () => false,
    appUpdateEvent: () => false,
    localRunTarget: () => null,
    runAlive: () => false,
    projectWorkflowFile: (id, file) => path.join(ws.workflows, file),
    productOwnerAgentOptions: () => ({ backlogDir: ws.backlog, projectId: p.id, folder: p.folder }),
    notify: () => {},
    events: { emit: () => {} },
    withPrState: (pr) => ({ ...pr, state: 'open' }),
    refreshPr: async (pr) => ({ ...pr, state: 'open' }),
    startWorkflowRun: async ({ issues: [{ number }] }) => {
      const runId = `20261217-100000-refinement-${number}`;
      starts.push(number);
      active.set(runId, { runId, approvals: new Map(), pendingGates: () => [] });
      return { runId };
    },
  });
  return { starts, stored, turns, dispatch: () => area.dispatchRoadmaps({ readPrs: false }) };
}

const REFRESHES = [
  { state: 'failed', error: 'The issue or base could not be read.' },
  { state: 'question', question: 'Which total?', recommendation: 'The week\'s' },
];
for (const refresh of REFRESHES) {
  for (const numbers of [[STOPPED, ELIGIBLE], [ELIGIBLE, STOPPED]]) {
    test(`#1036 a refinement in state ${refresh.state} holds no file: with #${numbers.join(' before #')}, #${ELIGIBLE} starts in a free slot`, async (t) => {
      const s = await setup(t, numbers, refresh);
      await s.dispatch();
      assert.deepEqual(s.starts, [ELIGIBLE], `#${ELIGIBLE} takes the free slot`);
      const { runId, error, issueRefresh } = s.stored(STOPPED);
      assert.deepEqual([runId, error, issueRefresh.state], [null, null, refresh.state], 'the stopped item still waits for the owner');
      assert.equal(s.turns.length, 0, 'no model call');
    });
  }
}
