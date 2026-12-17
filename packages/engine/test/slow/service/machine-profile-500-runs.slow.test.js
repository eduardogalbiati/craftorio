// #1033 the owner's limits: with 500 runs of the last 7 days (logs of 1 MB), settings:machineProfile answers in under
// 200 ms and holds the engine's thread for under 50 ms. It reads a clock, so it is one of the slow tests; that the
// channel opens no log, whatever the machine is, is in service/machine-profile-internals-367.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { setTimeout: wait } = require('node:timers/promises');
const { makeService } = require('../../service/helpers');

const RUNS = 500;
const LOG_BYTES = 1024 * 1024;
const ANSWER_MS = 200;
const HOLD_MS = 50;
const BEAT_MS = 5;

test(`#1033 with ${RUNS} runs of 7 days settings:machineProfile answers in under ${ANSWER_MS} ms and holds the thread for under ${HOLD_MS} ms`, async (t) => {
  const { service, api } = makeService(t);
  api['settings:set']({ concurrentRuns: { enabled: true, max: 4 }, memoryGuard: { enabled: true, limitPercent: 25, floorPercent: 10 } });
  const line = `${JSON.stringify({ type: 'agent.output', ts: new Date().toISOString(), text: 'x'.repeat(900) })}\n`;
  const log = line.repeat(Math.ceil(LOG_BYTES / line.length));
  for (let i = 0; i < RUNS; i++) {
    const dir = path.join(service.workspace().runs, `run-${i}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'events.jsonl'), log);
  }

  let held = 0;
  let last = performance.now();
  const beat = () => { const now = performance.now(); held = Math.max(held, now - last - BEAT_MS); last = now; };
  const timer = setInterval(beat, BEAT_MS);
  t.after(() => clearInterval(timer));
  await wait(BEAT_MS * 4);
  held = 0; // what held the thread before the question is not the channel's
  const asked = performance.now();
  await api['settings:machineProfile']();
  const answered = performance.now() - asked;
  await wait(BEAT_MS * 4);

  assert.ok(answered < ANSWER_MS && held < HOLD_MS, `answered in ${Math.round(answered)} ms, held the thread for ${Math.round(held)} ms`);
});
