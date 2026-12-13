// Deliveries reads summaries only. These checks use the real status, folder and cost-free UI helpers.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const { withI18n } = require('@craftorio/shared/test/i18n-sandbox');
const { createDom, textOf } = require('@craftorio/ui-kit/test/mini-dom');
const { esc, agentLabel } = require('@craftorio/ui-kit/test/page-pieces');

function deliveries(runDiff) {
  const { window, document, errors } = createDom();
  const $ = s => document.querySelector(s);
  document.body.innerHTML = '<div id="run-deliveries"></div><div id="run-artifact-files"></div>';
  const opened = [], requests = [], selected = [];
  const panel = { files: [], runId: 'one', root: $('#run-artifact-files'), select: item => selected.push(item.path) };
  window.DiffViewerModel = require('@craftorio/ui-kit/diff-viewer-model');
  window.DiffViewer = { open: item => opened.push(item) };
  window.RunChatModel = require('../../views/runchat/run-chat-model');
  const api = { runDiff: async (...args) => { requests.push(args); return runDiff(...args); } };
  const sandbox = withI18n({ $, document, window, api, esc, agentLabel, StatusPill: require('@craftorio/ui-kit/status-pill') });
  vm.runInNewContext(fs.readFileSync(require.resolve('../../views/run/run-deliveries.js'), 'utf8'), sandbox);
  const view = { run: { id: 'one', title: '<img>', status: 'success' }, events: [] };
  return { $, view, errors, panel, selected, opened, requests, render: () => window.RunDeliveries.render(view, panel), refresh: window.RunDeliveries.refreshSearch };
}
const finish = (step_id, output) => ({ type: 'step.finished', step_id, output });
const settle = () => new Promise(resolve => setImmediate(resolve));

test('Deliveries uses the last suite attempt, never treats a skipped or unreported result as a pass', async () => {
  const { $, view, errors, render } = deliveries(async () => ({ files: [] }));
  view.events.push(
    finish('suite', { kind: 'suite', status: 'pass' }), finish('suite', { kind: 'suite', status: 'hang', round: 2 }),
    finish('ci', { ci_status: 'pending' }), finish('e2e', { status: 'skipped' }), finish('red_check', {}),
    finish('acceptance_tests', { tests_added: ['test/a.js', 'test/<script>.js'], e2e_files: ['test/a.js'] }),
  );
  render();
  await settle();
  assert.equal($('.rd-heading img'), null);
  assert.equal($('.rd-checks script'), null);
  assert.equal($('.rd-checks [data-status="success"]'), null);
  for (const state of ['failed', 'pending', 'skipped']) assert.ok($('.rd-checks [data-status="' + state + '"]'));
  assert.equal($('.rd-checks').querySelectorAll('li').length, 6);
  assert.deepEqual(errors, []);
});

test('Deliveries requests a summary, leaves folders open and links an exact path to the shared diff viewer', async () => {
  const { $, render, requests, opened, errors } = deliveries(async () => ({ files: [
    { file: 'src/a.js', added: 4, deleted: 1 }, { file: 'src/b.js', added: 1, deleted: 3 },
  ] }));
  render();
  await settle();
  const group = $('.rd-files details');
  group.open = true;
  render();
  assert.deepEqual(requests, [['one', null, null, true]]);
  assert.equal($('.rd-files details').open, true);
  assert.match(textOf($('.rd-count')), /\+5\s*−4/);
  $('[data-rd-file="src/b.js"]').click();
  assert.equal(opened[0].runId, 'one');
  assert.equal(opened[0].file, 'src/b.js');
  assert.deepEqual(errors, []);
});

test('A late diff from the previous run cannot replace reported files or invent missing line counts', async () => {
  let release;
  const late = new Promise(resolve => { release = resolve; });
  const { $, view, panel, render } = deliveries(id => id === 'one' ? late : { simulated: true, files: [] });
  render();
  view.run = { id: 'two', mock: true, status: 'running' };
  panel.runId = 'two';
  view.events.push(finish('develop', { files_changed: ['folder/latest.md'] }));
  render();
  await settle();
  release({ files: [{ file: 'obsolete.md', added: 2, deleted: 0 }] });
  await settle();
  assert.ok($('[data-rd-file="folder/latest.md"]'));
  assert.equal($('[data-rd-file="obsolete.md"]'), null);
  assert.equal($('.rd-count'), null);
});

test('Artifact search also finds late arrivals, opens a real path, and resets on run change', async () => {
  const { $, view, panel, selected, render, refresh } = deliveries(() => ({ files: [] }));
  render();
  const input = $('.rd-search input');
  input.value = 'RESUME';
  input.oninput();
  panel.files = [{ path: 'reports/résumé.md', name: 'résumé.md' }, { path: 'process/jobs.log' }];
  refresh();
  assert.equal($('.rd-matches').querySelectorAll('button').length, 1);
  $('[data-rd-art]').click();
  assert.deepEqual(selected, ['reports/résumé.md']);
  assert.equal(input.value, '');
  input.value = 'jobs';
  render();
  assert.equal($('.rd-search input').value, 'jobs');
  view.run = { id: 'next', status: 'running' };
  render();
  await settle();
  assert.equal($('.rd-search input').value, '');
});
