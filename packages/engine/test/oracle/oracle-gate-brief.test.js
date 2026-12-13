// #714: a gate brief from the persisted run, suite logs, issue body and local Git refs.
const test = require('node:test');
const assert = require('node:assert/strict');
const { gateRun, APPROVAL_ID, ISSUES, OLD_FAILURE, HEADER_FAILURE, TIMEOUT_FAILURE, HEADER_DETAIL } = require('../fixtures/oracle-gate-714');

async function briefOf(runDir) {
  const { buildGateBrief } = require('../../domains/oracle/oracle-gate-brief');
  return await buildGateBrief({ runDir, approvalId: APPROVAL_ID, issues: ISSUES });
}

function contains(brief, phrases) {
  for (const phrase of phrases) assert.ok(brief.includes(phrase), `Missing from the gate brief: ${phrase}`);
}

test('#714 the brief includes the open gate, issue task evidence and earlier human answers', async (t) => {
  const { runDir } = gateRun(t);
  const brief = await briefOf(runDir);
  contains(brief, [
    'The router suite is still red', 'Repeat the verification', 'Stop the run',
    'The header result needs a second look', 'The suite runs again',
    'Preserve HTTP status', 'router.txt:1', 'Check downstream timeout', 'Needs a downstream fixture',
    'Confirm the scoped router changes', 'Keep the original HTTP status',
  ]);
  assert.match(brief, /(?:\[x\]|\b(?:done|complete|implemented)\b)[^\n]*Preserve HTTP status|Preserve HTTP status[^\n]*\b(?:done|complete|implemented)\b/i);
  assert.match(brief, /(?:\[ \]|\b(?:pending|open|missing|incomplete|not done|not implemented)\b)[^\n]*Check downstream timeout|Check downstream timeout[^\n]*\b(?:pending|open|missing|incomplete|not done|not implemented)\b/i);
  assert.match(brief, /approved|accepted|scope-1[^\n]*true/i);
});

test('#714 the brief names the triggering step and summarizes only the latest suite failures', async (t) => {
  const { runDir } = gateRun(t);
  const brief = await briefOf(runDir);
  contains(brief, ['suite', 'Latest verification stopped on headers', ...HEADER_FAILURE, ...TIMEOUT_FAILURE]);
  assert.ok(!brief.includes(OLD_FAILURE[0]), 'a failure from a superseded suite must not enter the brief');
  assert.ok(!brief.includes(HEADER_DETAIL), 'full failure output belongs in the drill-down');
});

test('#714 the brief reports the branch diff stat and whether the base moved', async (t) => {
  for (const moved of [true, false]) {
    const { runDir } = gateRun(t, { moved });
    const brief = await briefOf(runDir);
    contains(brief, ['router.txt', '1 insertion', '1 deletion']);
    assert.ok(!brief.includes('base-only.txt'), 'the diff stat should describe changes made by the run branch');
    assert.match(brief, moved
      ? /base[^\n]*(?:moved|advanced|changed|true)/i
      : /base[^\n]*(?:unchanged|did not move|has not moved|false)/i);
  }
});

test('#714 the brief stays under 8 KB with long multibyte step output and an older gate beyond 200 events', async (t) => {
  const { runDir, events, writeEvents } = gateRun(t);
  const background = Array.from({ length: 220 }, () => ({
    type: 'log', level: 'info', message: 'Unrelated background activity',
  }));
  const latestSuite = { ...events[5], output: { ...events[5].output, details: '検証'.repeat(10000) } };
  writeEvents([...events.slice(0, 5), ...background, latestSuite, events[6]]);

  const brief = await briefOf(runDir);
  assert.ok(Buffer.byteLength(brief, 'utf8') < 8192, 'the brief must fit the byte budget');
  contains(brief, ['The router suite is still red', 'Keep the original HTTP status', HEADER_FAILURE[0]]);
});
