// Local mode without the push (owner, 2026-12-03, for Craftorio): feature.yaml's push_after_merge input
// reaches push_main's `push` field; "no" ends the run merged into the local base with nothing pushed, and the
// machine's push is never called. "yes" (the default) pushes as before (#861).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { methods } = require('../../engine/run/machine-steps');
const { loadWorkflow } = require('../../engine/workflow');

function fakeRun(push) {
  const calls = [];
  const events = [];
  return {
    calls,
    events,
    // the run's machine-step methods on a fake run
    run: Object.assign(Object.create(methods), {
      worktree: { repo: '/x/repo', base: 'main' },
      ctx: { local_merge: { merged: true }, inputs: { push_after_merge: push } },
      machine: { simulated: false, pushBase: async (a) => { calls.push(a); return { pushed: true, how: 'push', commits: ['abc'], target: 'origin' }; } },
      emitEvent: (type, ev) => events.push({ type, ...ev }),
    }),
  };
}
const step = { id: 'push_main', type: 'push_base', push: '{{ inputs.push_after_merge }}' };

test('push_after_merge no: merged locally, nothing pushed, the machine push never called', async () => {
  const f = fakeRun('no');
  const out = await methods.runPushBaseStep.call(f.run, step);
  assert.equal(out.pushed, false);
  assert.match(out.summary, /not pushed/);
  assert.equal(f.calls.length, 0);
  assert.equal(f.run.ctx.local_push.pushed, false);
});

test('push_after_merge yes: the local base is pushed as before', async () => {
  const f = fakeRun('yes');
  const out = await methods.runPushBaseStep.call(f.run, step);
  assert.equal(out.pushed, true);
  assert.deepEqual(f.calls, [{ repo: '/x/repo', base: 'main' }]);
});

test('feature.yaml: push_main reads push_after_merge, which defaults to no (#573)', () => {
  const wf = loadWorkflow(path.join(__dirname, '..', '..', '..', '..', 'workflows', 'feature.yaml'));
  assert.equal(wf.steps.find((s) => s.id === 'push_main').push, '{{ inputs.push_after_merge }}');
  assert.equal(wf.inputs.push_after_merge.default, 'no');
  assert.deepEqual(wf.inputs.push_after_merge.enum, ['yes', 'no']);
});
