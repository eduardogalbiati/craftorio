// #741 document runs (the write-doc workflow behind the Documents screen) wait on hold without an alert and have
// their own high limit, apart from the code runs' slots. Acceptance tests, written before the code.
//
// Seams (as waiting-runs-slot-423.test.js and run-queue-424.test.js): the service areas built on one small ctx
// (runs.js gives `active`, slotProblem, runSlots, runQueue and activeRuns; notifications.js gives notify and
// setUiContext); a live run is a fake entry of ctx.active. A document run's `wf` is the bundled write-doc workflow
// itself (loaded from its YAML), so the engine tells a document run from the workflow, never from the run's name.
//
// The interface these tests assume (the developer implements it as named):
// - Settings › Execution: `concurrentRuns.documents` (default 20) bounds the document runs at the same time; they never
//   count against `concurrentRuns.max` nor `perProject`, and the code runs never count against `documents`.
// - slotProblem({ mock, projectId, file }): `file` is the asking run's workflow file (as startWorkflowRun's spec);
//   'write-doc.yaml' asks for a document slot, any other workflow for a code slot. '' = it can start; a full
//   document limit refuses with a text naming the document runs.
// - runSlots(projectId?).used counts the code runs only.
// - activeRuns() gives each run `document: boolean` (true for a write-doc run).
// - runQueue(projectId?) → { queued, waiting, documents }: a document run that waits for the person is in `documents`
//   (never in `waiting`), each { runId, title (the document's title, inputs.title), item, document, waitsFor },
//   waitsFor 'interview' while its interview_answers gate is open.
// - Notify context (api.setNotifyContext → ctx.setUiContext) carries `docRunId`: the write-doc run whose document
//   the Documents screen shows. Leaving it (a context without that docRunId) while its interview_answers gate is open
//   emits ONE 'notify' notice ("the writer is waiting for your answers") whose target opens the document:
//   { view: 'docs', item, document, runId }. Nothing while the person is on that document.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { ISSUE_WORKFLOW, makeService, roadmapProject } = require('../service/helpers');
const { loadWorkflow } = require('../../engine/workflow');
const { BUNDLED_WORKFLOWS_DIR } = require('../../domains/workflow/workflows');

const TS = '2026-12-13T10:00:00.000Z';
const WRITE_DOC = path.join(BUNDLED_WORKFLOWS_DIR, 'write-doc.yaml');
const INTERVIEW = { approval_id: 'interview_answers:1', step_id: 'interview_answers', message: 'Answer the interview', choices: [], requested_at: TS };
const CODE_GATE = { approval_id: 'review:1', step_id: 'review', message: 'Approve the plan?', choices: [], requested_at: TS };

async function setup(t, concurrentRuns = {}) {
  const { service, api } = makeService(t);
  const ws = service.workspace();
  api['settings:set']({ concurrentRuns: { enabled: true, max: 2, perProject: 2, countSimulations: true, ...concurrentRuns } });
  fs.writeFileSync(path.join(ws.workflows, 'fixture-issue.yaml'), ISSUE_WORKFLOW);
  const p = await roadmapProject(api, ws, t, [1, 2], 'document-runs-741');
  const ctx = {
    ws,
    events: new EventEmitter(),
    withPrState: (pr) => (pr ? { ...pr, state: 'open', checkedAt: TS } : null),
    refreshPr: async (pr) => ({ ...pr, state: 'open' }),
    liveTitle: () => ({}),
    keepInterruptedMarks: () => {},
  };
  Object.assign(ctx, require('../../service/areas/notifications')(ctx));
  Object.assign(ctx, require('../../service/areas/runs')(ctx));
  const docWf = loadWorkflow(WRITE_DOC);
  const base = (runId, gate) => ({
    runId, projectId: p.id, mock: false, status: 'running', prMonitor: null, stackHold: null,
    approvals: new Map(gate ? [[gate.approval_id, {}]] : []), pendingGates: () => (gate ? [gate] : []),
    ctx: { steps: {} }, childRuns: [], sessions: new Map(),
    agentNames: () => [], displayNames: () => ({ steps: {} }), pauseState: () => null, stop: () => {},
  });
  // a code run of the project: at work (default) or waiting at a human gate
  const code = (runId, { gate = null } = {}) => ctx.active.set(runId, {
    ...base(runId, gate), wf: { metadata: { name: 'fixture-issue' }, steps: [] }, file: 'fixture-issue.yaml', inputs: {},
  });
  // a document run (write-doc): at work (default) or waiting at its interview
  const doc = (runId, { gate = null, title = `Document ${runId}`, item = `item-${runId}` } = {}) => ctx.active.set(runId, {
    ...base(runId, gate), wf: docWf, file: WRITE_DOC, inputs: { item, document: 'intent', title, interview: true },
  });
  return { ctx, ws, projectId: p.id, code, doc };
}

test('#741 a fresh workspace bounds document runs at 20 by default (concurrentRuns.documents)', async (t) => {
  const { ws } = await setup(t);
  const settings = require('../../domains/workspace/settings');
  assert.deepEqual(
    [settings.DEFAULT_SETTINGS.concurrentRuns.documents, settings.readSettings(ws).concurrentRuns.documents],
    [20, 20],
  );
});

test('#741 20 document runs start while 2 code runs hold the code slots; the 21st document run waits', async (t) => {
  const s = await setup(t, { max: 2, perProject: 2 });
  s.code('c1');
  s.code('c2');
  const started = [];
  for (let i = 1; i <= 20; i++) {
    started.push(s.ctx.slotProblem({ mock: false, projectId: s.projectId, file: 'write-doc.yaml' }) === '');
    s.doc(`d${i}`);
  }
  const twentyFirst = s.ctx.slotProblem({ mock: false, projectId: s.projectId, file: 'write-doc.yaml' });
  assert.deepEqual([started.filter(Boolean).length, twentyFirst === ''], [20, false]);
  assert.match(twentyFirst, /document/i);
});

test('#741 a code run never waits for document runs: 20 document runs at work leave both code slots free', async (t) => {
  const s = await setup(t, { max: 2, perProject: 2 });
  for (let i = 1; i <= 20; i++) s.doc(`d${i}`);
  assert.equal(s.ctx.slotProblem({ mock: false, projectId: s.projectId, file: 'fixture-issue.yaml' }), '');
  s.code('c1');
  assert.equal(s.ctx.slotProblem({ mock: false, projectId: s.projectId, file: 'fixture-issue.yaml' }), '');
  s.code('c2');
  assert.match(s.ctx.slotProblem({ mock: false, projectId: s.projectId, file: 'fixture-issue.yaml' }), /runs (of this project )?in progress/);
});

test('#741 the document limit is its own setting: with concurrentRuns.documents 3 the 4th document run waits, a code run still starts', async (t) => {
  const s = await setup(t, { max: 2, perProject: 2, documents: 3 });
  for (const id of ['d1', 'd2', 'd3']) s.doc(id);
  assert.deepEqual(
    [
      s.ctx.slotProblem({ mock: false, projectId: s.projectId, file: 'write-doc.yaml' }) === '',
      s.ctx.slotProblem({ mock: false, projectId: s.projectId, file: 'fixture-issue.yaml' }) === '',
    ],
    [false, true],
  );
});

test('#741 runSlots counts the code runs only; runs:active marks each document run', async (t) => {
  const s = await setup(t, { max: 2, perProject: 2 });
  s.code('c1');
  for (const id of ['d1', 'd2', 'd3']) s.doc(id);
  const slots = s.ctx.runSlots(s.projectId);
  const kinds = s.ctx.activeRuns().map((r) => `${r.runId}:${r.document === true}`).sort();
  assert.deepEqual([slots.used, slots.max, kinds.join(' ')], [1, 2, 'c1:false d1:true d2:true d3:true']);
});

test('#741 a document run at its interview is on hold in the queue\'s documents, not among the waiting runs', async (t) => {
  const s = await setup(t);
  s.code('c1', { gate: CODE_GATE });
  s.doc('d1', { gate: INTERVIEW, title: 'Resumo do mês', item: 'monthly-report' });
  const q = s.ctx.runQueue();
  const docs = (q.documents || []).map((d) => [d.runId, d.title, d.item, d.document, d.waitsFor].join('|'));
  assert.deepEqual(
    [q.waiting.map((w) => w.runId).join(' '), docs.join(' ')],
    ['c1', 'd1|Resumo do mês|monthly-report|intent|interview'],
  );
});

test('#741 a document run that fails still shows as failed: it is not on hold in the queue', async (t) => {
  const s = await setup(t);
  s.doc('d1', { title: 'Resumo do mês' });
  s.ctx.active.get('d1').status = 'failed';
  const q = s.ctx.runQueue();
  const failed = s.ctx.activeRuns().find((r) => r.runId === 'd1');
  assert.deepEqual([(q.documents || []).length, q.waiting.length, failed?.status], [0, 0, 'failed']);
});

test('#741 leaving the document with interview questions open sends ONE notification that opens the document', async (t) => {
  const s = await setup(t);
  s.doc('d1', { gate: INTERVIEW, title: 'Resumo do mês', item: 'monthly-report' });
  const shown = [];
  s.ctx.events.on('notify', (n) => shown.push(n));
  // on the document: no nudge
  s.ctx.setUiContext({ focused: true, docRunId: 'd1' });
  s.ctx.setUiContext({ focused: true, docRunId: 'd1' });
  assert.equal(shown.length, 0);
  // left for the Runs screen, then for the Backlog: one nudge only
  s.ctx.setUiContext({ focused: true, runId: null });
  s.ctx.setUiContext({ focused: true, poProjectId: s.projectId });
  assert.equal(shown.length, 1);
  const n = shown[0];
  const target = n.target || {};
  assert.deepEqual([target.view, target.item, target.document, target.runId], ['docs', 'monthly-report', 'intent', 'd1']);
  assert.match(`${n.title} ${n.body}`, /answers/i);
});

test('#741 leaving a document whose interview is answered sends no notification', async (t) => {
  const s = await setup(t);
  s.doc('d1', { title: 'Resumo do mês', item: 'monthly-report' }); // the writer at work: no open interview gate
  const shown = [];
  s.ctx.events.on('notify', (n) => shown.push(n));
  s.ctx.setUiContext({ focused: true, docRunId: 'd1' });
  s.ctx.setUiContext({ focused: true, runId: null });
  assert.equal(shown.length, 0);
});
