// #587 the roadmaps' second look (areas/roadmap.js checkStillRoadmaps): a running roadmap that an event
// missed stands still with a free slot and an item nothing holds; the look logs it with how long it stood
// still and dispatches it by the same rules as always. A paused roadmap, a roadmap whose slots are all
// taken and an item already started are left alone.
//
// Seams: the area built from a small ctx, as roadmap-memory-hold-128.test.js; ctx.slotProblem is the
// runs area's answer (a free slot or not), ctx.startWorkflowRun a stub at the run boundary, ctx.active
// the live runs (a started item's run is put there, as the runs area does).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const roadmaps = require('../../domains/roadmap/roadmap');
const { ISSUE_WORKFLOW, makeService, roadmapIssue, roadmapProject } = require('../service/helpers');

const loadArea = () => require('../../service/areas/roadmap');

// a simulated roadmap of one stage, items #1 and #2, in `state`
async function setup(t, { state = 'running' } = {}) {
  const { service, api } = makeService(t);
  const ws = service.workspace();
  fs.writeFileSync(path.join(ws.workflows, 'fixture-issue.yaml'), ISSUE_WORKFLOW);
  const p = await roadmapProject(api, ws, t, [1, 2], 'still-587');
  roadmaps.saveStages(ws.backlog, p.id, [
    { items: [1, 2].map((number) => ({ workflow: 'fixture-issue.yaml', number, mock: true, inputs: { mode: 'local' } })) },
  ], { issues: [roadmapIssue(1), roadmapIssue(2)] });
  roadmaps.setState(ws.backlog, p.id, 'running', { simulated: true, stage: null });
  if (state === 'paused') roadmaps.setState(ws.backlog, p.id, 'paused', { simulated: true, stage: null });
  const slots = { free: 1 };
  const active = new Map();
  const starts = [];
  const area = loadArea()({
    ws,
    active,
    slotProblem: () => (slots.free <= 0 ? 'All slots are in use' : ''),
    memoryHold: async () => '',
    budgetBlock: () => null,
    refillRoadmap: () => {},
    roadmapRelease: async () => false,
    appUpdateEvent: () => false,
    localRunTarget: () => null,
    runAlive: () => false,
    projectWorkflowFile: (id, file) => path.join(ws.workflows, file),
    notify: () => {},
    events: { emit: () => {} },
    withPrState: (pr) => ({ ...pr, state: 'open' }),
    refreshPr: async (pr) => ({ ...pr, state: 'open' }),
    startWorkflowRun: async (o) => {
      const runId = `20261210-190000-still${starts.length}`;
      starts.push(o.inputs?.task || o.file);
      slots.free -= 1;
      active.set(runId, { runId, approvals: new Map(), pendingGates: () => [] });
      return { runId };
    },
  });
  const items = () => roadmaps.readRoadmap(ws.backlog, p.id).stages[0].items;
  return { area, slots, starts, items, projectId: p.id };
}

test('#587 a running roadmap that stood still with a free slot is found, logged with how long, and its item starts once', async (t) => {
  const s = await setup(t);
  const warned = [];
  t.mock.method(console, 'warn', (m) => { warned.push(String(m)); });
  const still = await s.area.checkStillRoadmaps();
  assert.equal(still.length, 1, 'the roadmap stood still');
  assert.equal(still[0].projectId, s.projectId);
  assert.equal(still[0].items[0], s.items()[0].id, 'the first item a free slot lets start');
  assert.equal(typeof still[0].stillMs, 'number', 'how long it stood still is recorded');
  assert.ok(warned.some((m) => m.includes('stood still') && m.includes('#1')), `logged: ${warned.join(' | ')}`);
  assert.equal(s.starts.length, 1, 'the dispatch started it');
  assert.ok(s.items()[0].runId, 'item #1 has its run');

  // its run holds the only slot: the next look finds nothing, and #1 never starts twice
  assert.deepEqual(await s.area.checkStillRoadmaps(), []);
  assert.equal(s.starts.length, 1);
  assert.equal(s.items()[1].runId || null, null, '#2 waits for a slot');
});

test('#587 a roadmap whose slots are all taken did not stand still: nothing is logged, nothing starts', async (t) => {
  const s = await setup(t);
  s.slots.free = 0;
  assert.deepEqual(await s.area.checkStillRoadmaps(), []);
  assert.equal(s.starts.length, 0);
});

test('#587 a paused roadmap stays paused: the second look never starts its items', async (t) => {
  const s = await setup(t, { state: 'paused' });
  assert.deepEqual(await s.area.checkStillRoadmaps(), []);
  assert.equal(s.starts.length, 0);
});
