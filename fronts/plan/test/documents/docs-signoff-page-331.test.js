// #331 Plan sign-off, the page part of fronts/plan/views/docs/docs-signoff.js (DocsSignoff.create(ctx) →
// { html(o), click(el), choose(o), ... }): the done state read from the engine (docs:plan-signoff), a failed
// placement's error and Try again (docs:place-issues), a second sign-off of the same plan, the approve keeping its
// choices only and #746 "Create issues" keeping what it created in the approve's record. The file runs
// in a bare vm sandbox with app.js's globals it reads (t, esc, api, errMsg, timers), the engine (window.api) faked;
// assertions compare strings and counts only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const FILE = path.join(__dirname, '..', '..', 'views', 'docs', 'docs-signoff.js');
const PROJECT = 'proj';
const ITEM = 'monthly-summary';
const PLAN = ['# Plan', '', '## Order of work', '', '1. Summary calculations', '2. Docs and version', ''].join('\n');
const RESULT = {
  created: [{ number: 10, title: 'Monthly summary: Summary calculations', url: 'https://github.com/o/r/issues/10' }],
  epic: { number: 9, title: 'Monthly summary', url: 'https://github.com/o/r/issues/9' },
  stage: null,
};

function page(api) {
  const i18n = require('@craftorio/shared/i18n');
  i18n.setLanguage('en');
  const timers = [];
  const sandbox = {
    esc: (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]),
    t: (...a) => i18n.t(...a),
    errMsg: (e) => String(e?.message || e),
    DocModel: require('@craftorio/shared/doc-model'),
    RoadmapModel: require('@craftorio/shared/roadmap-model'),
    DocsPrimary: { yesNoGate: () => false, atLastStage: () => false },
    api,
    setTimeout: (fn) => { timers.push(fn); return timers.length; },
    clearTimeout: () => {},
    console,
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(FILE, 'utf8'), sandbox, { filename: FILE });
  const out = { renders: 0, errors: [], views: [] };
  const docs = { projectId: PROJECT, items: [{ item: ITEM, title: 'Monthly summary' }] };
  out.view = sandbox.DocsSignoff.create({ docs, render: () => { out.renders += 1; }, error: (m) => out.errors.push(String(m)), showView: (v) => out.views.push(String(v)) });
  out.timers = timers;
  // runs the pending timers one by one (each a read of the record), at most `max`
  out.drain = async (max = 1000) => {
    let n = 0;
    while (timers.length && n < max) { await timers.shift()(); n += 1; }
    return n;
  };
  return out;
}

const flush = async () => { for (let i = 0; i < 5; i += 1) await new Promise((r) => setImmediate(r)); };
const clickOn = (action) => (sel) => (sel === '[data-docs-signoff-action]' ? { dataset: { docsSignoffAction: action } } : null);
const accepted = { doc: 'plan', item: ITEM }; // an accepted plan, no run on it
const gate = (runId) => ({ doc: 'plan', item: ITEM, runId, gate: { id: 'g1' }, data: { source: { markdown: PLAN } } });

test('#331 page: an accepted plan shows its latest sign-off\'s done state, read from the engine', async () => {
  const p = page({ planSignoff: async () => ({ runId: 'r1', projectId: PROJECT, item: ITEM, result: { ...RESULT, stage: { id: 's2', number: 2 } } }) });
  p.view.html(accepted);
  await flush();
  const html = p.view.html(accepted);
  assert.match(html, /data-testid="signoff-done"/);
  assert.match(html, /#10/);
  assert.match(html, /In stage 2 of the Roadmap/);
  assert.match(html, /Open the Roadmap/);
});

test('#331 page: a failed placement shows its error and Try again, which places the issues again', async () => {
  const calls = [];
  const failed = { runId: 'r1', projectId: PROJECT, item: ITEM, result: RESULT, error: 'gh: HTTP 502' };
  const p = page({
    planSignoff: async () => failed,
    placePlanOnRoadmap: async (...a) => { calls.push(a.map(String)); return { ...failed, error: undefined, result: { ...RESULT, stage: { id: 's2', number: 2 } } }; },
  });
  p.view.html(accepted);
  await flush();
  const html = p.view.html(accepted);
  assert.match(html, /data-testid="signoff-error"/);
  assert.match(html, /gh: HTTP 502/);
  assert.match(html, /data-testid="signoff-retry"/);
  assert.equal(p.view.click(clickOn('retry')), true);
  await flush();
  assert.deepEqual(calls, [[PROJECT, 'r1']]);
  const after = p.view.html(accepted);
  assert.doesNotMatch(after, /signoff-error/);
  assert.match(after, /In stage 2 of the Roadmap/);
});

// #746 signing the Plan only saves it: the gate of a second sign-off shows neither a preview nor the old done state
test('#331 page: a second sign-off of the same plan (another run) shows no preview and not the old done state', async () => {
  const p = page({
    planSignoff: async () => ({ runId: 'r1', projectId: PROJECT, item: ITEM, result: RESULT }),
    getBacklog: async () => ({ epics: [] }),
    getRoadmap: async () => ({ state: 'planned', stages: [] }),
  });
  p.view.html(accepted);
  await flush();
  assert.match(p.view.html(accepted), /signoff-done/);
  p.view.html(gate('r2'));
  await flush();
  const html = p.view.html(gate('r2'));
  assert.doesNotMatch(html, /signoff-preview/);
  assert.doesNotMatch(html, /signoff-done/);
});

test('#331 page: the approve keeps the sign-off\'s choices (stage none) and reads nothing after it (#746)', async () => {
  const chosen = [];
  let reads = 0;
  const p = page({
    getBacklog: async () => ({ epics: [] }),
    getRoadmap: async () => ({ state: 'planned', stages: [] }),
    choosePlanSignoff: async (runId, choices) => { chosen.push(JSON.stringify([runId, choices])); return {}; },
    planSignoff: async () => { reads += 1; return { live: true }; },
  });
  p.view.html(gate('r1'));
  await flush();
  await p.view.choose(gate('r1'));
  // #376 the choices carry the plan's execution mode; this plan says nothing about PRs: 'together'
  assert.deepEqual(chosen, [JSON.stringify(['r1', { epic: { title: 'Monthly summary' }, stage: 'none', language: 'en', execution: 'together' }])]);
  assert.equal(p.timers.length, 0);
  assert.equal(reads, 0);
});

// #746 the approved plan's record (its run's choices, no result yet): "Create issues" keeps the issues it created there
test('#746 page: "Create issues" keeps the created issues in the approve\'s record (docs:signoff-created)', async () => {
  const kept = [];
  let n = 20;
  const approved = { doc: 'plan', item: ITEM, data: { status: 'accepted', source: { file: `docs/work/${ITEM}/plan.md`, markdown: PLAN } } };
  const p = page({
    getBacklog: async () => ({ epics: [] }),
    getRoadmap: async () => ({ state: 'planned', stages: [] }),
    planSignoff: async () => ({ runId: 'r1', projectId: PROJECT, item: ITEM, choices: { stage: 'none' } }),
    createBacklogIssue: async (projectId, title, body, labels, parent, stage, key) => { n += 1; return { issues: [{ number: n, title, key, local: true }] }; },
    recordPlanIssues: async (projectId, item, runId, created, epic) => {
      kept.push(JSON.parse(JSON.stringify({ projectId, item, runId, created: created.map((c) => c.number), epic: epic?.number })));
      return { runId, result: { created, epic, stage: null } };
    },
  });
  p.view.html(approved);
  await flush();
  assert.match(p.view.html(approved), /data-testid="signoff-preview"/);
  await p.view.createIssues(approved);
  assert.deepEqual(kept, [{ projectId: PROJECT, item: ITEM, runId: 'r1', created: [22, 23], epic: 21 }]);
  const html = p.view.html(approved);
  assert.match(html, /data-testid="signoff-done"/);
  assert.match(html, /L-22/);
  assert.match(html, /2 issues created/);
});
