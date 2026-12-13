// #714: The Oracle's gate wake, feed and run events, with local provider and checker substitutes.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createOracle, spentOn } = require('../../domains/oracle/oracle');

const gate = (approvalId) => ({
  runId: 'run-714',
  approvalId,
  brief: 'The suite failed in test/queue.test.js.',
});

function setup(t, overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oracle-gate-analysis-'));
  const modelRequests = [];
  const runEvents = [];
  const oracle = createOracle({
    dir: () => dir,
    tools: () => [],
    skillsDirs: () => [],
    settings: () => ({ oracle: { gateModel: 'claude-haiku-4-5', gateMaxTokens: 800 } }),
    agent: () => ({ model: 'claude-opus-5-5', effort: 'high' }),
    refuseReal: () => { throw new Error('Acceptance tests use local substitutes only.'); },
    gateTurn: async (request) => {
      modelRequests.push(request);
      return { text: 'The queue failure needs a base comparison.', costUsd: 0.01, sessionId: `gate-${modelRequests.length}` };
    },
    appendRunEvent: (runId, event) => { runEvents.push({ ...event, runId }); },
    ...overrides,
  });
  t.after(() => {
    oracle.release();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { dir, modelRequests, oracle, runEvents };
}

test('#714 gives each gate a fresh session with the configured model and token cap', async (t) => {
  const { modelRequests, oracle } = setup(t);
  const chat = await oracle.ask({ question: 'How is the run doing?', mock: true });
  assert.ok(chat.state.sessionId, 'a chat session already exists');
  await oracle.wake({ gates: [gate('approval-one'), gate('approval-two')], mock: true });

  assert.equal(modelRequests.length, 2, 'two gates require two provider turns');
  for (const request of modelRequests) {
    assert.equal(request.model, 'claude-haiku-4-5');
    assert.equal(request.maxTokens, 800);
    assert.ok(!request.sessionId, 'a gate must not resume a provider session');
    assert.match(request.prompt, /test\/queue\.test\.js/);
  }
  const followUp = await oracle.ask({ question: 'What did we discuss?', mock: true });
  assert.equal(followUp.state.sessionId, chat.state.sessionId);
});

test('#714 defaults to a bounded gate turn on a cheaper model than Opus', async (t) => {
  const { modelRequests, oracle } = setup(t, { settings: () => ({}) });
  await oracle.wake({ gates: [gate('approval-one')], mock: true });

  assert.equal(modelRequests.length, 1);
  assert.match(modelRequests[0].model, /(?:haiku|sonnet)/i);
  assert.ok(Number.isSafeInteger(modelRequests[0].maxTokens) && modelRequests[0].maxTokens > 0);
});

test('#714 publishes a gate analysis to the feed and run, and accounts for its cost', async (t) => {
  const { dir, oracle, runEvents } = setup(t);
  await oracle.wake({ gates: [gate('approval-one')], mock: true });

  const entry = oracle.history().find((message) => message.approvalId === 'approval-one');
  assert.equal(entry?.text, 'The queue failure needs a base comparison.');
  assert.equal(entry?.runId, 'run-714');
  assert.equal(entry?.costUsd, 0.01);
  const event = runEvents.find((item) => item.type === 'oracle.gate_analysis');
  assert.equal(event?.runId, 'run-714');
  assert.equal(event?.approvalId, 'approval-one');
  assert.equal(event?.text, entry.text);
  assert.equal(spentOn(dir), 0.01);
});

for (const [ok, verdict] of [[false, 'red on base'], [true, 'green on base']]) {
  test(`#714 records ${verdict} with checker command and output without an approval click`, async (t) => {
    const checks = [];
    const { oracle, runEvents } = setup(t, {
      gateChecker: async (request) => {
        checks.push(request);
        return { ok, command: 'node --test test/queue.test.js', text: 'Base checkout test output' };
      },
    });
    const failure = { name: 'drains the queue', file: 'test/queue.test.js', error: 'queue is empty' };
    await oracle.wake({ gates: [{ ...gate('approval-one'), failures: [failure] }], mock: true });

    assert.equal(checks.length, 1, 'the checker runs before the owner answers');
    assert.equal(checks[0].runId, 'run-714');
    assert.deepEqual(checks[0].files, ['test/queue.test.js']);
    assert.equal(checks[0].env?.CRAFTORIO_SIMULATION_ONLY, '1');
    const event = runEvents.find((item) => item.type === 'oracle.gate_analysis');
    assert.equal(event?.baseProof?.verdict, verdict);
    assert.equal(event?.baseProof?.command, 'node --test test/queue.test.js');
    assert.equal(event?.baseProof?.output, 'Base checkout test output');
  });
}

test('#714 leaves the gate open when the model recommends approval', async (t) => {
  const { oracle, runEvents } = setup(t, {
    gateTurn: async () => ({ text: 'Approve this gate now.', costUsd: 0, sessionId: 'gate-one' }),
  });
  await oracle.wake({ gates: [gate('approval-one')], mock: true });

  assert.equal(oracle.history().some((entry) => entry.approvalId === 'approval-one'), true, 'the analysis completed');
  assert.equal(runEvents.some((event) => event.type === 'approval.resolved'), false);
});
