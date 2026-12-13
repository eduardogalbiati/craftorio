// #741 document runs (write-doc, the Documents screen) in the sidebar: on hold like a pull request, with no attention
// badge, in their own group "Documents · N" that works as a reminder of where each document stopped; a click opens the
// document on the Documents screen, never the run screen. Acceptance tests, written before the code.
//
// Seams: packages/ui-kit/run-queue.js's pure texts (Node: module.exports) and the real page (renderer-app-harness.js,
// its fake DOM) for the panel, its click and the Run item's gates badge (renderNavRuns, run-meta.js).
//
// The interface these tests assume (the developer implements it as named):
// - runs:queue (api.runQueue) answers { queued, waiting, documents }: `documents` the document runs waiting for the
//   person, each { runId, title (the document's title), item, document ('intent' | 'spec' | 'plan'), waitsFor:
//   'interview' | 'review' | 'sign' | 'issues', questions (the open interview questions, for 'interview') }.
// - indicatorText never counts the documents among the "waiting" runs.
// - The panel (#run-queue-panel) draws them in their own group (data-testid="run-queue-panel-documents"), headed
//   "Documents · N" ("Documentos · N" in pt-BR), each row with the document's title and what it waits for
//   (pt-BR: "3 perguntas da entrevista", "revisão para ler", "pronto para assinar", "Criar issues"); never the
//   workflow's name. A row is #rq-entry-d<i> with data-rq="d<i>"; its click opens the document through the Documents
//   front (window.DocsActions.openDoc(item, document, { runId })), not window.showRun.
// - A run of state.runs whose run is a document run (`document: true`, workflow 'write-doc.yaml') waiting at its
//   interview_answers gate adds nothing to the Run item's gates badge (#nav-run-gates); a code run's gate still does.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadApp } = require('../renderer-app-harness');

const load = () => require(path.join(__dirname, '..', '..', 'run-queue.js'));

const CODE_WAITING = { runId: 'r3', title: 'Run waiting for merge', issue: 33, waits: 'merge', pr: 7, prUrl: 'https://github.com/o/r/pull/7', since: '2026-12-13T09:00:00Z' };
const DOCS = [
  { runId: 'd1', title: 'Resumo do mês', item: 'monthly-report', document: 'intent', waitsFor: 'interview', questions: 3, since: '2026-12-13T09:10:00Z' },
  { runId: 'd2', title: 'Painel de custos', item: 'cost-panel', document: 'spec', waitsFor: 'review', since: '2026-12-13T09:20:00Z' },
  { runId: 'd3', title: 'Plano de migração', item: 'migration', document: 'plan', waitsFor: 'sign', since: '2026-12-13T09:30:00Z' },
  { runId: 'd4', title: 'Fila de execuções', item: 'run-queue', document: 'plan', waitsFor: 'issues', since: '2026-12-13T09:40:00Z' },
];

test('#741 indicatorText: the documents on hold are not counted among the waiting runs', () => {
  const { indicatorText } = load();
  const withDocs = indicatorText({ queued: [], waiting: [CODE_WAITING], documents: DOCS });
  assert.match(withDocs, /(^|· )1 waiting\b/);
  assert.doesNotMatch(indicatorText({ queued: [], waiting: [], documents: DOCS }), /waiting/);
});

async function openPanel(queue, { language = null } = {}) {
  const app = loadApp({ api: { runQueue: async () => queue } });
  app.el('#run-queue-panel').classList.add('hidden');
  await app.boot();
  await app.settle(10);
  // after the boot: it applies the settings' interface language (the harness answers getSettings with {}: English)
  if (language) app.sandbox.I18n.setLanguage(language);
  app.el('#nav-run-queue').contains = () => true; // a click inside the button is not a click outside the panel
  await app.click('#nav-run-queue');
  return { app, html: String(app.el('#run-queue-panel').innerHTML || '') };
}

test('#741 pt-BR: the panel groups the documents under "Documentos · 4", each with its title and what it waits for', async () => {
  const { app, html } = await openPanel({ queued: [], waiting: [CODE_WAITING], documents: DOCS }, { language: 'pt-BR' });
  try {
    assert.deepEqual(
      [
        html.includes('data-testid="run-queue-panel-documents"'),
        html.includes('Documentos · 4'),
        DOCS.every((d) => html.includes(d.title)),
        html.includes('3 perguntas da entrevista'),
        html.includes('revisão para ler'),
        html.includes('pronto para assinar'),
        html.includes('Criar issues'),
        html.includes('write-doc'),
        html.includes('Run waiting for merge'),
      ],
      [true, true, true, true, true, true, true, false, true],
    );
  } finally {
    app.sandbox.I18n.setLanguage('en');
  }
});

test('#741 the panel heads the documents group "Documents · 1" in English', async () => {
  const { html } = await openPanel({ queued: [], waiting: [CODE_WAITING], documents: [DOCS[0]] });
  assert.equal(html.includes('Documents · 1'), true);
});

test('#741 a click on a document of the queue opens it on the Documents screen, not the run screen', async () => {
  const { app } = await openPanel({ queued: [], waiting: [CODE_WAITING], documents: DOCS });
  app.run('window.__shown = []; window.showRun = (id) => { window.__shown.push(id); }');
  app.run('window.__opened = []; window.DocsActions = { openDoc: (item, doc, o) => { window.__opened.push([item, doc, (o && o.runId) || null].join("|")); } }');
  await app.click('#rq-entry-d0', { dataset: { rq: 'd0' }, within: ['#run-queue-panel'] });
  await app.settle(10);
  assert.deepEqual(
    [Array.from(app.run('window.__shown')), Array.from(app.run('window.__opened'))],
    [[], ['monthly-report|intent|d1']],
  );
});

const gate = (runId, approvalId, stepId) => `new Map([['${approvalId}', { run_id: '${runId}', approval_id: '${approvalId}', step_id: '${stepId}' }]])`;
const seedRun = (runId, workflow, document, approvals) => `state.runs.set('${runId}', { run: { id: '${runId}', status: 'running', workflow: '${workflow}', document: ${document}, project: 'demo', startedAt: Date.now() }, approvals: ${approvals}, steps: new Map() });`;

test('#741 a document run at its interview adds no attention badge; a code run at a gate still counts in it', async () => {
  const app = loadApp({ api: { runQueue: async () => ({ queued: [], waiting: [], documents: [DOCS[0]] }) } });
  await app.boot();
  await app.settle(10);
  app.run(`${seedRun('d1', 'write-doc.yaml', true, gate('d1', 'interview_answers:1', 'interview_answers'))} renderNavRuns();`);
  const badge = app.el('#nav-run-gates');
  const onlyDoc = [badge.classList.contains('hidden'), String(badge.textContent || '')];
  app.run(`${seedRun('c1', 'software-development.yaml', false, gate('c1', 'review:1', 'review'))} renderNavRuns();`);
  const withCode = [badge.classList.contains('hidden'), String(badge.textContent || '')];
  assert.equal(onlyDoc[0] === true || onlyDoc[1] === '0' || onlyDoc[1] === '', true, `badge with only a document run: ${onlyDoc.join(' ')}`);
  assert.deepEqual(withCode, [false, '1']);
});

// Review round 3 (f4e4268d2): a write-doc run without an item (a docs issue from the Backlog: no inputs.item,
// document: false from runs:active) stays a common run: its gate counts in the badge and it keeps its run card.
test('#741 a write-doc run without an item counts in the attention badge and keeps its run card', async () => {
  const app = loadApp({ api: { runQueue: async () => ({ queued: [], waiting: [], documents: [] }) } });
  await app.boot();
  await app.settle(10);
  app.run(`${seedRun('w1', 'write-doc.yaml', false, gate('w1', 'approval:1', 'approval'))} renderNavRuns();`);
  const badge = app.el('#nav-run-gates');
  const cards = String(app.el('#nav-runs').innerHTML || '');
  assert.deepEqual([badge.classList.contains('hidden'), String(badge.textContent || ''), cards.includes('data-run="w1"')], [false, '1', true]);
});
