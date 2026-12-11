// #573 The notification of a run that merged into the local base says whether the change was sent. Acceptance
// tests written before the code. Seam: runNotice (packages/engine/domains/workspace/notifications.js) on the
// workflow.finished event, whose summary carries local_merge and the push_main step's output (pushed true/false).
// Contract chosen here: kept local → the body says the change is on this computer, was not sent, and names the
// existing Push action; pushed → the body never says it was not pushed.
const test = require('node:test');
const assert = require('node:assert/strict');
const { runNotice } = require('../../domains/workspace/notifications');

const RUN = { workflow: 'feature', project: 'demo', mock: false };
const finished = (pushed) => ({
  type: 'workflow.finished', run_id: 'r1', status: 'success', error: null,
  summary: {
    local_merge: { branch: 'feat/x', base: 'main', commit: 'abc' },
    steps: { push_main: { visits: 1, output: { kind: 'push_base', pushed } } },
  },
});

test('#573 a run kept local is notified as on this computer, not sent, with the Push action', () => {
  const n = runNotice(finished(false), RUN);
  assert.equal(n.event, 'succeeded');
  assert.match(n.body, /computer|machine/i);
  assert.match(n.body, /not (been )?(pushed|sent)/i);
  assert.match(n.body, /\bPush\b/);
});

test('#573 a run whose base was pushed is not notified as not pushed', () => {
  const n = runNotice(finished(true), RUN);
  assert.equal(n.event, 'succeeded');
  assert.doesNotMatch(n.body, /not (yet |been )?(pushed|sent)|not pushed yet/i);
});
