// Beta (23/12/2026, regression tests, written before the fix): max_total_duration measures the work, and the time
// the machine sleeps (a laptop closed for the night) is not work. Two runs of the beta tester's roadmap (22/12 and
// 23/12) ended as "Maximum duration exceeded (worked 14.3h of 8h)" at the first step after the machine woke up,
// with their code already committed: the night asleep had counted as work.
// Seam: a WorkflowRun built and never started (as #416's and #644's tests), its limits checked through
// checkLimits(). The wall clock is faked (node:test mock timers, Date only) and the monotonic clock is the run's
// `monoClock`, which a test moves by hand: awake, both move; asleep, only the wall clock does (Linux's
// CLOCK_MONOTONIC, which process.hrtime reads, stops while the system is suspended).
require('../../domains/run').useRunComposition();
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { WorkflowRun } = require('../../engine/workflow');

const H = 3600e3;
const FIXTURE = `apiVersion: craftorio/v1
kind: Workflow
metadata: { name: fixture-sleep-limits-beta }
providers:
  claude: { type: claude-code, command: claude, args: ["-p"] }
orchestrator:
  limits:
    max_total_duration: 8h
    max_total_cost_usd: 5
agents:
  dev: { provider: claude, model: claude-opus-5-5, session: ephemeral }
steps:
  - id: develop
    agent: dev
    prompt: "Implement it."
  - id: test
    agent: dev
    prompt: "Test it."
`;

// the run's clock starts a whole hour before now, whatever today is
const T0 = Math.floor(Date.now() / H) * H - H;

function build(t) {
  t.mock.timers.enable({ apis: ['Date'], now: T0 });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sleep-limits-beta-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'wf.yaml');
  fs.writeFileSync(file, FIXTURE);
  const run = new WorkflowRun({ file, inputs: {}, mock: true, runsDir: path.join(dir, 'runs'), skillsDirs: [] });
  run.orchestrator = { id: 'orchestrator' };
  let mono = 1e6;
  run.monoClock = () => mono;
  const events = [];
  run.on('event', (ev) => events.push(ev));
  run.startedAt = Date.now();
  run.noteSleep();
  const clock = {
    work: (ms) => { t.mock.timers.tick(ms); mono += ms; },
    sleep: (ms) => t.mock.timers.tick(ms),
  };
  return { run, events, clock };
}

const exceeded = (events) => events.find((e) => e.type === 'limit.exceeded' && e.limit === 'max_total_duration');

test('beta: 2h of work, a 10h night asleep, 1h more: the night is not work and the run goes on', (t) => {
  const { run, events, clock } = build(t);
  clock.work(2 * H);
  clock.sleep(10 * H);
  clock.work(1 * H);
  assert.doesNotThrow(() => run.checkLimits());
  assert.equal(exceeded(events), undefined);
});

test('beta: 9h of real work still exceed the 8h limit, a night asleep in the middle or not', (t) => {
  const { run, events, clock } = build(t);
  clock.work(4 * H);
  clock.sleep(10 * H);
  clock.work(5 * H);
  assert.throws(() => run.checkLimits(), /Maximum duration exceeded \(worked 9h of 8h\)/);
  const ev = exceeded(events);
  assert.equal(Math.round(ev.worked_ms / H), 9);
  assert.equal(Math.round(ev.slept_ms / H), 10);
});

test('beta: asleep while the run waits for its pull request, the night is counted once (as the wait), not twice', (t) => {
  const { run, events, clock } = build(t);
  clock.work(2 * H);
  run.openWait('pr_monitor');
  clock.sleep(10 * H);
  run.closeWait('pr_monitor');
  clock.work(7 * H);
  // 2h + 7h of work: over the limit. Taking the night off twice would leave -1h and let the run go on.
  assert.throws(() => run.checkLimits(), /worked 9h of 8h/);
  assert.equal(Math.round(exceeded(events).slept_ms / H), 0);
});

test('beta: a wall clock set back (or a few seconds of drift) never adds work nor takes it off', (t) => {
  const { run, clock } = build(t);
  clock.work(1 * H);
  t.mock.timers.setTime(Date.now() - 2000);
  clock.work(1 * H);
  assert.equal(run.sleepClockMs(), 0);
});
