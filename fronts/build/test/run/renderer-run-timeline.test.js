// The run's recorded timeline keeps visit indices even across missing timestamps.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const { withI18n } = require('@craftorio/shared/test/i18n-sandbox.js');
const { esc, agentLabel, installClock, NOW, iso } = require('@craftorio/ui-kit/test/page-pieces.js');

function timeline() {
  const dialog = {
    setAttribute() {}, showModal() { this.open = true; },
    close() { this.open = false; this.onclose(); }, remove() {},
  };
  const document = { createElement: () => dialog, body: { appendChild() {} } };
  const sandbox = vm.createContext(withI18n({ window: {}, esc, agentLabel, document, timeOf: iso, fmtNum: String, fmtDur: (ms) => ms / 1000 + 's' }));
  installClock(sandbox);
  vm.runInContext(fs.readFileSync(require.resolve('../../views/run/run-timeline.js'), 'utf8'), sandbox);
  return { ...sandbox.window.RunTimeline, dialog };
}

test('A missing visit is not invented; overlapping steps count once and gaps are not called pauses', () => {
  const { render } = timeline();
  const html = render({ status: 'success', startedAt: NOW, finishedAt: NOW + 10000, steps: [
    { step: 'ci', durationMs: 5000 },
    { step: 'develop', ts: iso(NOW), durationMs: 4000 },
    { step: 'test', ts: iso(NOW + 3000), durationMs: 4000 },
  ] });
  assert.match(html, /In steps<\/dt><dd>7s/);
  assert.match(html, /Between steps<\/dt><dd>3s/);
  assert.match(html, /Some step times/);
  assert.doesNotMatch(html, /NaN|Infinity|pause/i);
});

test('A live human gate ends at now, and a run with no visits does not draw a fictitious bar', () => {
  const { render } = timeline();
  const run = { status: 'running', startedAt: NOW - 30000, steps: [] };
  assert.doesNotMatch(render(run), /data-pass/);
  run.steps.push({ step: 'human_review', type: 'human_approval', ts: iso(NOW - 20000), status: 'waiting', durationMs: 0 });
  const html = render(run);
  assert.match(html, /Waiting for a decision/);
  assert.match(html, /In steps<\/dt><dd>20s/);
  assert.doesNotMatch(html, /Run completed/);
});

test('The phase drawer opens the selected original visit after a skipped time and retry', () => {
  const { render, bind, dialog } = timeline();
  const run = { status: 'success', steps: [
    { step: 'ci', ts: null },
    { step: 'suite', ts: iso(NOW - 4000), durationMs: 2000, visit: 1, status: 'failed' },
    { step: 'suite', ts: iso(NOW - 2000), durationMs: 2000, visit: 2, status: 'done' },
  ] };
  const html = render(run);
  const phase = html.match(/data-phase="(\d+)"/)[1];
  const box = {};
  const click = (dataset) => ({ target: { closest: () => ({ dataset }) } });
  let index;
  bind({ querySelector: () => box }, run, { openStep: (i) => { index = i; } });
  box.onclick(click({ phase }));
  assert.ok(dialog.open);
  assert.match(dialog.innerHTML, /data-visit="2"/);
  dialog.onclick(click({ visit: '2' }));
  assert.equal(index, 2);
  assert.equal(dialog.open, false);
});

test('Only a developer revisit marks a return, and the marker opens that visit rather than its screenshots', () => {
  const { render, bind, dialog } = timeline();
  const order = ['develop', 'testid_check', 'developer_screenshots', 'code_review'];
  const steps = order.concat(order).map((step, i) => ({
    step, visit: i < order.length ? 1 : 2, durationMs: 200, ts: iso(NOW + i * 200), status: 'done',
  }));
  const run = { status: 'success', startedAt: NOW, finishedAt: NOW + 5400, steps };
  const html = render(run);
  assert.equal(html.match(/<span class="text-prose">Back to development<\/span>/g)?.length, 1);
  assert.match(html, /<span>2\.7s<\/span>/);
  const box = {};
  bind({ querySelector: () => box }, run, { openStep: () => {} });
  box.onclick({ target: { closest: () => ({ dataset: { point: '0' } }) } });
  assert.match(dialog.innerHTML, /data-visit="4"/);
  assert.match(dialog.innerHTML, /visit 2/);
});
