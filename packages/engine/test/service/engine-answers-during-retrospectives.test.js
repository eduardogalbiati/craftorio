// #975: the minute check of the automatic retrospectives (service/channels/nightwatch.js checkRetrospectives) does not
// hold the engine: a finding over the daily cap (#785) waits without its run's log being read, and the logs of the
// findings that may start are read while the channels answer. Checked by order and by count, never by a clock.
// No run starts: the check is given a startWorkflowRun that only notes what it was asked, and CRAFTORIO_SIMULATION_ONLY
// stays on (only the check's own question, simulation.simulationOnly(), is answered "no", or it would not run at all).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const runs = require('../../domains/run/runs');
const { writeSettings } = require('../../domains/workspace/settings');
const { loadWorkflow } = require('../../engine/run/load');
const simulation = require('../../engine/simulation');
const createBudget = require('../../service/areas/budget');
const createNightwatch = require('../../service/channels/nightwatch');
const { BUNDLED_WORKFLOWS_DIR } = require('../../service/common');
const { makeService } = require('./helpers');

const FINDINGS = 4;
const PER_DAY = 5;
// more than one: a single turn of the event loop between two blocking reads is not enough
const ANSWERS = 5;
const HOUR = 3600e3;

const turn = () => new Promise((resolve) => { setImmediate(resolve); });
const sourceId = (i) => `source-${i}`;

// a finished run whose log has a failed step and `lines` lines of streamed output
function writeRun(ws, runId, lines) {
  const dir = path.join(ws.runs, runId);
  const at = (ms) => new Date(Date.now() - 2 * HOUR + ms).toISOString();
  const events = [
    { type: 'workflow.started', run_id: runId, workflow: 'feature', file: 'feature.yaml', mock: false, inputs: {}, ts: at(0) },
    { type: 'step.started', step_id: 'suite', visit: 1, ts: at(1) },
    ...Array.from({ length: lines }, (_, i) => ({ type: 'session.stream', session_id: 's', turn: 1, ts: at(2), item: { kind: 'text', text: `line ${i} ${'x'.repeat(200)}` } })),
    { type: 'step.finished', step_id: 'suite', visit: 1, error: 'exit 1', output: { status: 'fail' }, ts: at(3) },
    { type: 'workflow.finished', status: 'success', ts: at(4) },
  ];
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'events.jsonl'), `${events.map((e) => JSON.stringify(e)).join('\n')}\n`);
  fs.writeFileSync(path.join(dir, 'summary.json'), JSON.stringify({
    run_id: runId, workflow: 'feature', status: 'success', mock: false, inputs: {}, sessions: [], progress: [], child_runs: [], local_merge: null,
    started_at: at(0), finished_at: at(4), duration_ms: 4,
  }));
}

// FINDINGS deferred findings, one per recorded run, and `started` retrospectives started in the last 24 h;
// → { api, ws, starts: the runs whose retrospective was asked for, check(): what the engine does every minute }
function setup(t, { started, lines = 5 }) {
  const { service, api } = makeService(t);
  const ws = service.workspace();
  for (let i = 0; i < FINDINGS; i++) writeRun(ws, sourceId(i), lines);
  // without a price the estimate is infinite and no finding ever starts
  const { model } = loadWorkflow(path.join(BUNDLED_WORKFLOWS_DIR, 'retrospective.yaml')).agents.retro;
  writeSettings(ws, { retrospectives: { mode: 'on' }, prices: { [model]: { input: 1, output: 1 } } });
  runs.listRuns(ws.runs); // indexed, as in an engine that is already running
  fs.writeFileSync(path.join(ws.root, 'learnings-inbox.json'), JSON.stringify({
    items: [],
    retrospectiveSince: Date.now() - HOUR,
    retrospectiveScan: { since: Date.now() - HOUR, failures: [], unreadIds: [] },
    occurrences: Array.from({ length: started }, (_, i) => ({ key: JSON.stringify(['repeat', 'feature', `earlier-${i}`]), runId: `earlier-${i}`, pending: false, cost: 0, tokens: 0, queuedAt: Date.now() - HOUR })),
    deferred: Array.from({ length: FINDINGS }, (_, i) => ({ kind: 'repeat', workflow: 'feature', step: `suite-${i}`, runId: sourceId(i), focus: 'The suite step failed.' })),
  }));
  const starts = [];
  /** @type {any} */
  const ctx = {
    ws, events: new EventEmitter(), activeRuns: () => [], agentUsageRuns: () => [],
    startWorkflowRun: async ({ automaticRetrospective }) => {
      starts.push(automaticRetrospective.trigger.runId);
      return { runId: `retrospective-${starts.length}` };
    },
  };
  Object.assign(ctx, createBudget(ctx));
  t.mock.method(simulation, 'simulationOnly', () => false);
  let check;
  const timers = t.mock.method(globalThis, 'setInterval', (fn) => { check = fn; return { unref() {} }; });
  createNightwatch(ctx);
  timers.mock.restore();
  return { api, ws, starts, check };
}

test('#975 findings over the daily cap read no run log, and start once the cap allows', async (t) => {
  const { ws, starts, check } = setup(t, { started: PER_DAY });
  const read = t.mock.method(fs, 'readFileSync');
  const logsRead = () => read.mock.calls.map((c) => path.relative(ws.runs, String(c.arguments[0])).split(path.sep)).filter(([, file]) => file === 'events.jsonl').map(([id]) => id);
  for (let minute = 0; minute < 3; minute++) {
    check();
    for (let i = 0; i < 20; i++) await turn();
  }
  assert.deepEqual(starts, [], 'the cap is reached');
  assert.deepEqual(logsRead(), [], 'each minute read the whole log of every finding that cannot start');
  writeSettings(ws, { retrospectives: { perDay: 100 } });
  // the logs are read in a worker: as many checks as it takes, a minute at most
  for (const end = Date.now() + 60e3; starts.length < FINDINGS && Date.now() < end;) { check(); await turn(); }
  assert.deepEqual([...starts].sort(), Array.from({ length: FINDINGS }, (_, i) => sourceId(i)), 'kept, and started when the cap allows');
});

test('#975 projects:list answers while the logs of the findings that may start are read', async (t) => {
  const { api, starts, check } = setup(t, { started: 0, lines: 3000 });
  let answers = 0;
  const errors = t.mock.method(console, 'error', () => {});
  check();
  // a check that failed says so in the log and starts nothing: the loop ends there
  while (starts.length < FINDINGS && !errors.mock.callCount()) {
    await turn();
    await api['projects:list']();
    if (starts.length < FINDINGS) answers++;
  }
  assert.deepEqual(errors.mock.calls.map((c) => c.arguments.join(' ')), []);
  assert.equal(starts.length, FINDINGS);
  assert.ok(answers >= ANSWERS, `projects:list answered ${answers} time(s) while the logs were read: the engine was blocked until it ended`);
});
