// A secret scan that did not happen is never taken for one that passed. The step's output names which of the three
// it is (result: clean | found | not_checked, and why); gitleaks not installed in a run that sends the change outside
// the computer (a push, a pull request) asks the person at an engine gate first: check again, send anyway, keep it
// on this computer. A run that keeps the change local only says so at its end. A simulated run never asks; a run
// with gitleaks installed is as before.
// Seam: the bundled workflows' own secret_scan step on a small run state (helpers/fake-gitleaks.js), its gate
// answered by a stub requestApproval; push_base, the end of the run and the notification on fake runs.
require('../../domains/run').useRunComposition();
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const I18n = require('@craftorio/shared/i18n');
const { ROOT, commit, installGitleaks, planted, plainGit, project, removeGitleaks, scan } = require('../helpers/fake-gitleaks');
const secretScan = require('../../engine/secret-scan');
const { methods: machineMethods } = require('../../engine/run/machine-steps');
const { methods: scanMethods } = require('../../engine/run/secret-scan-step');
const { WorkflowRun, loadWorkflow } = require('../../engine/workflow');
const { render } = require('../../engine/run/templates');
const { runNotice } = require('../../domains/workspace/notifications');

plainGit();
const LIMIT = { timeout: 120000 };
const REMOTE = { mode: 'remote' };
const LOCAL_PUSH = { mode: 'local', push_after_merge: 'yes' };
const LOCAL = { mode: 'local', push_after_merge: 'no' };

// a requestApproval that answers each gate in turn (`answers`), recording what it was asked; `before` runs first
function gate(answers, before = () => {}) {
  const asked = [];
  return {
    asked,
    requestApproval: async (g) => { asked.push(g); await before(asked.length); return { answer: answers[asked.length - 1] }; },
  };
}
const changed = (t) => {
  const where = project(t);
  commit(where.dir, 'the change', { 'src/new.txt': 'nothing here\n' });
  return where;
};

// ---- which of the three ---------------------------------------------------------------------------

test('result: clean, found, or not checked with why', () => {
  assert.deepEqual(secretScan.resultOf({ status: 'pass' }), { result: 'clean' });
  assert.deepEqual(secretScan.resultOf({ status: 'fail' }), { result: 'found' });
  assert.deepEqual(secretScan.resultOf({ status: 'skipped', not_checked: 'not_installed' }), { result: 'not_checked', not_checked: 'not_installed' });
  assert.deepEqual(secretScan.resultOf({ status: 'error', not_checked: 'timed_out' }), { result: 'not_checked', not_checked: 'timed_out' });
  assert.deepEqual(secretScan.resultOf({ status: 'error' }), { result: 'not_checked', not_checked: 'failed' });
  assert.deepEqual(secretScan.resultOf({ status: 'skipped', message: 'Secrets not scanned: gitleaks is not installed.' }), { result: 'not_checked', not_checked: 'not_installed' });
});

test('installed: a clean scan in a run that sends asks nothing and says clean', LIMIT, async (t) => {
  installGitleaks(t);
  const g = gate([]);
  const { out } = await scan(t, 'fix', changed(t), { inputs: REMOTE, state: g });
  assert.equal(out.status, 'pass');
  assert.equal(out.result, 'clean');
  assert.equal(out.not_checked, undefined);
  assert.equal(out.decision, undefined);
  assert.equal(g.asked.length, 0);
});

test('installed: a finding says found and asks nothing (the workflow routes it as before)', LIMIT, async (t) => {
  installGitleaks(t);
  const where = project(t);
  commit(where.dir, 'the change', { 'src/config.txt': `token ${planted()}\n` });
  const g = gate([]);
  const { out } = await scan(t, 'fix', where, { inputs: REMOTE, state: g });
  assert.equal(out.status, 'fail');
  assert.equal(out.result, 'found');
  assert.equal(g.asked.length, 0);
});

test('installed: gitleaks that fails says not checked, failed (its own gate, as before)', LIMIT, async (t) => {
  installGitleaks(t, { mode: 'error' });
  const g = gate([]);
  const { out } = await scan(t, 'fix', changed(t), { inputs: REMOTE, state: g });
  assert.equal(out.status, 'error');
  assert.equal(out.result, 'not_checked');
  assert.equal(out.not_checked, 'failed');
  assert.equal(g.asked.length, 0);
});

test('timed out: gitleaks stopped after its time says timed_out, never a pass', LIMIT, async (t) => {
  if (process.platform === 'win32') return t.skip('a shebang script stands for gitleaks');
  const where = changed(t);
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'slow-gitleaks-'));
  t.after(() => fs.rmSync(bin, { recursive: true, force: true }));
  const file = path.join(bin, 'gitleaks');
  fs.writeFileSync(file, '#!/usr/bin/env node\nsetTimeout(() => {}, 60000);\n', { mode: 0o755 });
  const range = await secretScan.commitRange(where.dir, { refs: ['refs/heads/main'] });
  const out = await secretScan.scanSecrets({ dir: where.dir, file, range, timeout: 300 });
  assert.equal(out.status, 'error');
  assert.equal(out.not_checked, 'timed_out');
  assert.match(out.message, /timed out/);
  assert.equal(out.message_key, 'engine.secret_scan_timed_out');
});

test('off: turned off says not checked, off, and asks nothing', LIMIT, async (t) => {
  installGitleaks(t);
  const g = gate([]);
  const { out } = await scan(t, 'fix', changed(t), { inputs: { ...REMOTE, secret_scan: 'off' }, state: g });
  assert.deepEqual([out.result, out.not_checked], ['not_checked', 'off']);
  assert.equal(g.asked.length, 0);
});

// ---- not installed ----------------------------------------------------------------------------------

test('not installed, the change stays on this computer: no question, said as not checked', LIMIT, async (t) => {
  removeGitleaks(t);
  const g = gate([]);
  const { out } = await scan(t, 'fix', changed(t), { inputs: LOCAL, state: g });
  assert.equal(out.status, 'skipped');
  assert.deepEqual([out.result, out.not_checked, out.sends], ['not_checked', 'not_installed', false]);
  assert.equal(g.asked.length, 0);
  assert.equal(out.ends_run, undefined);
});

test('not installed, the run sends: it asks first, in plain words, with the three answers and how to install', LIMIT, async (t) => {
  removeGitleaks(t);
  const g = gate(['send']);
  const { out, events } = await scan(t, 'fix', changed(t), { inputs: REMOTE, state: g });
  assert.equal(g.asked.length, 1);
  const [asked] = g.asked;
  assert.equal(asked.raw, true);
  assert.deepEqual(asked.choices.map((c) => c.id), ['recheck', 'send', 'keep_local']);
  assert.deepEqual(asked.choices.map((c) => c.label), ['Check again', 'Send anyway', 'Keep it on my computer']);
  assert.match(asked.shape.what, /not checked for secrets/);
  assert.match(asked.shape.details.join('\n'), /install gitleaks/i);
  assert.equal(asked.shape.recommend.option, 'recheck');
  // send anyway: taken as the person chose, and said
  assert.deepEqual([out.result, out.not_checked, out.decision, out.sends], ['not_checked', 'not_installed', 'send', true]);
  assert.equal(out.ends_run, undefined);
  assert.match(events.filter((e) => e.type === 'log').map((e) => e.message).join('\n'), /sent without the secret scan/);
});

test('not installed, every way of sending asks: Remote, Fork + PR, Local with the push on, ci, release', LIMIT, async (t) => {
  removeGitleaks(t);
  for (const inputs of [REMOTE, { mode: 'fork' }, LOCAL_PUSH]) {
    const g = gate(['send']);
    await scan(t, 'feature', changed(t), { inputs, state: g });
    assert.equal(g.asked.length, 1, JSON.stringify(inputs));
  }
  for (const name of ['ci', 'release', 'chore', 'deps']) {
    const wf = loadWorkflow(path.join(ROOT, 'workflows', `${name}.yaml`));
    const step = wf.steps.find((s) => s.type === 'secret_scan');
    const defaults = Object.fromEntries(Object.entries(wf.inputs || {}).map(([k, v]) => [k, v?.default ?? '']));
    const sends = (inputs) => render(String(step.sends), { inputs: { ...defaults, ...inputs } }).trim();
    assert.equal(typeof step.sends, 'string', `${name}: its secret_scan says whether the run sends (the fragment's)`);
    if (wf.inputs?.mode) {
      assert.equal(sends({}), 'no', `${name}: Local by default, push off (#573)`);
      assert.equal(sends({ mode: 'remote' }), 'yes', name);
      assert.equal(sends({ mode: 'local', push_after_merge: 'yes' }), 'yes', name);
    } else assert.equal(sends({}), 'yes', `${name}: no Local mode, it always sends`);
  }
});

test('not installed, check again: installed in the meantime, the scan runs and passes', LIMIT, async (t) => {
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, missing: process.env.CRAFTORIO_E2E_CLI_MISSING };
  removeGitleaks(t);
  // installed while the gate waits; the machine's own environment back last (the helpers' restores run in order)
  const g = gate(['recheck'], () => {
    installGitleaks(t);
    t.after(() => {
      Object.assign(process.env, { PATH: env.PATH, HOME: env.HOME });
      if (env.missing === undefined) delete process.env.CRAFTORIO_E2E_CLI_MISSING; else process.env.CRAFTORIO_E2E_CLI_MISSING = env.missing;
    });
  });
  const { out } = await scan(t, 'fix', changed(t), { inputs: REMOTE, state: g });
  assert.equal(g.asked.length, 1);
  assert.deepEqual([out.status, out.result, out.decision], ['pass', 'clean', undefined]);
});

test('not installed, check again while still missing: it asks again', LIMIT, async (t) => {
  removeGitleaks(t);
  const g = gate(['recheck', 'keep_local']);
  await scan(t, 'fix', changed(t), { inputs: REMOTE, state: g });
  assert.equal(g.asked.length, 2);
});

test('not installed, keep it on my computer in a run that cannot land locally: the run ends before anything leaves', LIMIT, async (t) => {
  removeGitleaks(t);
  const g = gate(['keep_local']);
  const { out } = await scan(t, 'fix', changed(t), { inputs: REMOTE, state: g });
  assert.equal(out.decision, 'keep_local');
  assert.equal(out.ends_run.status, 'cancelled');
  assert.match(out.ends_run.message, /nothing was sent/);
});

test('not installed, keep it on my computer in a Local run with the push on: merged, push_main does not push', LIMIT, async (t) => {
  removeGitleaks(t);
  const g = gate(['keep_local']);
  const { out, state } = await scan(t, 'feature', changed(t), { inputs: LOCAL_PUSH, state: g });
  assert.equal(out.decision, 'keep_local');
  assert.equal(out.ends_run, undefined);
  state.ctx.steps = { secret_scan: { output: out } };
  assert.equal(state.secretScanKeepsLocal(), true);
  const calls = [];
  const events = [];
  const run = Object.assign(Object.create({ ...machineMethods, ...scanMethods }), {
    worktree: { repo: '/x/repo', base: 'main' },
    ctx: { local_merge: { merged: true }, inputs: LOCAL_PUSH, steps: { secret_scan: { output: out } } },
    machine: { simulated: false, pushBase: async (a) => { calls.push(a); return { pushed: true, how: 'push', commits: ['abc'], target: 'origin' }; } },
    emitEvent: (type, ev) => events.push({ type, ...ev }),
  });
  const pushed = await machineMethods.runPushBaseStep.call(run, { id: 'push_main', type: 'push_base', push: '{{ inputs.push_after_merge }}' });
  assert.equal(calls.length, 0, 'the machine push is never called');
  assert.equal(pushed.pushed, false);
  assert.equal(pushed.secrets_not_checked, true);
  assert.match(pushed.summary, /not checked/);
});

test('not installed, an answer that is no choice (a timeout, an auto-approve) keeps it on this computer', LIMIT, async (t) => {
  removeGitleaks(t);
  const g = gate([true]);
  const { out } = await scan(t, 'fix', changed(t), { inputs: REMOTE, state: g });
  assert.equal(out.decision, 'keep_local');
});

test('not installed, a later round of the scan keeps the answer already given: asked once', LIMIT, async (t) => {
  removeGitleaks(t);
  const g = gate([]);
  const { out } = await scan(t, 'fix', changed(t), { inputs: REMOTE, state: g, steps: { secret_scan: { output: { kind: 'secret_scan', decision: 'send' } } } });
  assert.equal(g.asked.length, 0);
  assert.equal(out.decision, 'send');
});

test('not installed, a simulated run never asks', LIMIT, async (t) => {
  removeGitleaks(t);
  const g = gate([]);
  const { out } = await scan(t, 'fix', changed(t), { inputs: REMOTE, state: { ...g, machine: { simulated: true } } });
  assert.equal(g.asked.length, 0);
  assert.deepEqual([out.result, out.not_checked, out.decision], ['not_checked', 'not_installed', undefined]);
});

// ---- the end of the run -------------------------------------------------------------------------------

const endRun = (outputs) => {
  const events = [];
  const run = Object.assign(Object.create(WorkflowRun.prototype), {
    ctx: { steps: Object.fromEntries(Object.entries(outputs).map(([id, output]) => [id, { output }])) },
    emitEvent: (type, ev) => events.push({ type, ...ev }),
  });
  run.sayUncheckedSecrets();
  return events.filter((e) => e.type === 'log');
};
const notChecked = (more = {}) => ({ kind: 'secret_scan', status: 'skipped', result: 'not_checked', not_checked: 'not_installed', message: 'Secrets not scanned: gitleaks is not installed.', ...more });

test('end of the run: a scan not checked is said again, a line of its own with its catalog key', () => {
  const [log] = endRun({ secret_scan: notChecked() });
  assert.equal(log.level, 'warn');
  assert.equal(log.step_id, undefined, 'not a note under the step');
  assert.equal(log.message_key, 'engine.secret_scan_unchecked_end');
  assert.match(log.message, /Secrets not checked/);
  assert.equal(endRun({ secret_scan: notChecked({ decision: 'send' }) })[0].message_key, 'engine.secret_scan_unchecked_end_sent');
});

test('end of the run: nothing said for a clean scan, one turned off or one with nothing to scan', () => {
  assert.deepEqual(endRun({ secret_scan: { kind: 'secret_scan', status: 'pass', result: 'clean' } }), []);
  assert.deepEqual(endRun({ secret_scan: notChecked({ not_checked: 'off' }) }), []);
  assert.deepEqual(endRun({ secret_scan: notChecked({ not_checked: 'no_commits' }) }), []);
});

test('end of the run: ends_run ends the run there, its transitions not taken', () => {
  const events = [];
  const run = Object.assign(Object.create(WorkflowRun.prototype), { emitEvent: (type, ev) => events.push({ type, ...ev }) });
  const next = run.endFromStep({ id: 'secret_scan' }, { visits: 1, iteration: 1 }, { ends_run: { status: 'cancelled', message: 'kept' } }, Date.now());
  assert.equal(next, 'end');
  assert.deepEqual(run.endStatus, { status: 'cancelled', message: 'kept' });
  assert.equal(events.find((e) => e.type === 'step.transition').to, 'end');
});

test('notification: a successful run whose scan was not checked says so, next to where the change is', () => {
  const finished = (output) => runNotice({ type: 'workflow.finished', status: 'success', summary: { local_merge: { base: 'main' }, steps: { secret_scan: { output }, push_main: { output: { pushed: false } } } } }, { name: 'r' });
  assert.match(finished(notChecked()).body || JSON.stringify(finished(notChecked())), /Secrets not checked \(gitleaks is not installed\)/);
  assert.doesNotMatch(JSON.stringify(finished({ kind: 'secret_scan', status: 'pass', result: 'clean' })), /Secrets not checked/);
});

// ---- both languages -------------------------------------------------------------------------------

test('catalogs: every new text is in English and Portuguese, and Portuguese says merge', () => {
  const en = JSON.parse(fs.readFileSync(path.join(ROOT, 'packages/shared/i18n/en.json'), 'utf8'));
  const pt = JSON.parse(fs.readFileSync(path.join(ROOT, 'packages/shared/i18n/pt-BR.json'), 'utf8'));
  const keys = Object.keys(en).filter((k) => /^engine\.secret_scan_(unchecked|reason|timed_out)|^notify\.secrets_not_checked/.test(k));
  assert.ok(keys.length >= 20, keys.join(', '));
  for (const k of keys) {
    assert.equal(typeof pt[k], 'string', `pt-BR has ${k}`);
    assert.notEqual(pt[k], en[k], `${k} is translated`);
    assert.doesNotMatch(pt[k], /mescl|juntar/i, k);
  }
  for (const k of ['workflow_texts.feature_secret_scan_desc', 'workflow_texts.release_secret_scan_desc']) assert.doesNotMatch(pt[k], /mescl|juntar/i, k);
  const before = I18n.getLanguage();
  try {
    I18n.setLanguage('pt-BR');
    assert.equal(I18n.t('engine.secret_scan_unchecked_keep_local'), 'Manter no meu computador');
  } finally {
    I18n.setLanguage(before);
  }
});
