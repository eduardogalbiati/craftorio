// #588 push_main's `bring_to` (fix.yaml, a Local hotfix of a two-branch project): once the fix is merged into the
// local production branch it is brought to the work branch, pushed with it when the run pushes, kept local when it
// does not; the log says why it was not pushed (Push after the merge off, or secrets not checked here). A fake run
// with the machine-step methods (as push-base-keep-local.test.js), the machine's bringFix answered by the test.
const test = require('node:test');
const assert = require('node:assert/strict');
const { methods } = require('../../engine/run/machine-steps');

function fakeRun({ push = 'yes', keepsSecrets = false, bring = { brought: true, commit: 'abcdef1234567890', pushed: true } } = {}) {
  const brings = [];
  const events = [];
  const run = Object.assign(Object.create(methods), {
    worktree: { repo: '/x/repo', base: 'prod' },
    ctx: { local_merge: { merged: true }, inputs: { push_after_merge: push, work_branch: 'hml' } },
    machine: {
      simulated: false,
      pushBase: async () => ({ pushed: true, how: 'push', commits: ['abc'], target: 'origin' }),
      bringFix: async (a) => { brings.push(a); if (bring instanceof Error) throw bring; return bring; },
    },
    emitEvent: (type, ev) => events.push({ type, ...ev }),
  });
  if (keepsSecrets) run.secretScanKeepsLocal = () => true;
  const logs = () => events.filter((e) => e.type === 'log').map((e) => String(e.message));
  return { run, brings, logs };
}
const step = { id: 'push_main', type: 'push_base', push: '{{ inputs.push_after_merge }}', bring_to: '{{ inputs.work_branch }}' };

test('#588 a pushed hotfix is brought to the work branch and pushed with it', async () => {
  const f = fakeRun();
  const out = await methods.runPushBaseStep.call(f.run, step);
  assert.equal(out.pushed, true);
  assert.equal(out.brought_to, 'hml');
  assert.equal(out.brought, true);
  assert.deepEqual(f.brings, [{ repo: '/x/repo', from: 'prod', to: 'hml', push: true }]);
  assert.ok(f.logs().some((l) => l.includes('Brought prod to the local hml') && l.includes('pushed')), f.logs().join(' | '));
});

test('#588 a hotfix kept local (Push after the merge off) is brought to the work branch, not pushed, and the log says why', async () => {
  const f = fakeRun({ push: 'no', bring: { brought: true, commit: 'abcdef1234567890' } });
  const out = await methods.runPushBaseStep.call(f.run, step);
  assert.equal(out.pushed, false);
  assert.equal(out.brought, true);
  assert.equal(f.brings[0].push, false);
  assert.ok(f.logs().some((l) => /not pushed/.test(l) && /Push after the merge is off/.test(l)), f.logs().join(' | '));
});

test('#588 a hotfix kept local because its secrets were not checked never says Push after the merge is off', async () => {
  const f = fakeRun({ keepsSecrets: true, bring: { brought: true, commit: 'abcdef1234567890' } });
  const out = await methods.runPushBaseStep.call(f.run, step);
  assert.equal(out.pushed, false);
  assert.equal(out.secrets_not_checked, true);
  assert.equal(out.brought, true);
  assert.equal(f.brings[0].push, false);
  const line = f.logs().find((l) => l.includes('Brought prod to the local hml')) || '';
  assert.ok(line, f.logs().join(' | '));
  assert.doesNotMatch(line, /Push after the merge is off/, 'the work branch is kept local for the secrets, not for the push setting');
});

test('#588 a fix that cannot be brought leaves the step done and says why', async () => {
  const f = fakeRun({ bring: Object.assign(new Error('conflict in a.txt\nmore'), { code: 'conflict' }) });
  const out = await methods.runPushBaseStep.call(f.run, step);
  assert.equal(out.pushed, true, 'the production push stands');
  assert.equal(out.brought, false);
  assert.equal(out.bring_error, 'Not brought to hml: conflict in a.txt');
});

test('#588 a push_main whose bring_to is the base itself brings nothing', async () => {
  const f = fakeRun();
  f.run.ctx.inputs.work_branch = 'prod';
  const out = await methods.runPushBaseStep.call(f.run, step);
  assert.equal(f.brings.length, 0);
  assert.equal(out.brought_to, undefined);
});
