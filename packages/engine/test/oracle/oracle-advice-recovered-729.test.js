// #729: a gate kept across a restart keeps the advice it already has: the wake-ups emit no thinking for it
// (the gate turn emits one only when the gate still needs an analysis).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { createWake } = require('../../domains/oracle/oracle-wake');
const { gateRun, RUN_ID, APPROVAL_ID } = require('../fixtures/oracle-gate-714');

function wakeOf(t) {
  const run = gateRun(t);
  const events = new EventEmitter();
  const advices = [];
  const batches = [];
  const wake = createWake({
    events,
    settings: () => ({}),
    file: () => path.join(run.root, 'wake.json'),
    runFolder: () => run.runDir,
    onWake: (batch) => { batches.push(batch); return {}; },
    onAdvice: (runId, approvalId, advice) => { advices.push({ runId, approvalId, advice }); },
    batchMs: 60000,
  });
  t.after(() => wake.stop());
  return { run, events, wake, advices, batches };
}

test('#729 a live gate gets a thinking advice from the wake-ups', async (t) => {
  const { run, events, wake, advices, batches } = wakeOf(t);
  events.emit('run:event', run.events.at(-1));
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(advices.map((a) => a.advice.state), ['thinking']);
  await wake.flush();
  assert.equal(batches.flatMap((b) => b.gates ?? [])[0]?.thinkingSent, true);
});

test('#729 a gate kept across a restart gets no thinking from the wake-ups (the gate turn sends it when needed)', async (t) => {
  const { run, events, wake, advices, batches } = wakeOf(t);
  const recovery = {
    type: 'run.recovered', ts: '2026-12-12T10:01:01Z', run_id: RUN_ID, step_id: 'test_failed',
    gate: true, kept_gate: APPROVAL_ID, lost_turns: [],
  };
  run.writeEvents([...run.events, recovery]);
  events.emit('run:event', recovery);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(advices, []);
  await wake.flush();
  const gate = batches.flatMap((b) => b.gates ?? [])[0];
  assert.ok(gate, 'a kept gate without an analysis is still analysed');
  assert.notEqual(gate.thinkingSent, true);
});
