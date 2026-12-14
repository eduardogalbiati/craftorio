// #800 a writer's draft the lint refused is said, not dropped in silence. A write-doc run of a new item writes the
// skeleton at its first step; at the end of `draft` the writer's answer misses a section, so the lint refuses it:
// the engine log names the problems (never "[object Object]"), the refusal is kept in the run's folder
// (docs-draft.json) and docs:list (the run's item) and docs:read (its document) carry `draftRefused: { problems }`.
// docs:apply-draft with the run (the editor's Write the draft again) writes a draft that passes and drops the refusal;
// a draft that passes at the end of `draft` is written and committed as before, with no refusal.
// Seam: the Documents channels (fronts/plan/channels/docs.js) with the run's events emitted on ctx.events.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('node:events');
const { makeRepo } = require('../repo-workflow-fixtures-485');

const ITEM = '2026-12-13-probe';
const FRONT = ['---', `item: ${ITEM}`, 'stage: intent', 'status: draft', 'date: 2026-12-13', '---', '', '# Intent: Probe', ''];
const SECTIONS = {
  Problem: 'The export fails for large files.',
  'Proposed outcome': 'Large files export.',
  'Affected users and systems': 'Readers of the reports.',
  Constraints: 'No new dependency.',
  'Open questions': 'None.',
};
const draftOf = (sections) => [...FRONT, ...Object.entries(sections).flatMap(([h, body]) => [`## ${h}`, '', body, ''])].join('\n');
const GOOD = draftOf(SECTIONS);
const { Problem: _dropped, ...withoutProblem } = SECTIONS;
const MISSING = draftOf(withoutProblem);

function tmp(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function setup(t) {
  const repo = makeRepo(t, { 'README.md': '# app\n' });
  const projects = tmp(t, 'docs-800-projects-');
  fs.writeFileSync(path.join(projects, 'app.json'), JSON.stringify({ id: 'app', name: 'App', folder: repo.dir }));
  const runs = tmp(t, 'docs-800-runs-');
  const run = {
    runId: 'r800', projectId: 'app', status: 'running', wf: { metadata: { name: 'write-doc' } },
    inputs: { item: ITEM, document: 'intent', title: 'Probe', project_path: repo.dir }, pendingGates: () => [],
  };
  const ctx = { ws: { projects, runs }, events: new EventEmitter(), active: new Map([[run.runId, run]]), runFolder: (id) => path.join(runs, id) };
  const channels = require('../../fronts/plan/channels/docs')(ctx);
  const call = (name, params) => channels.find((c) => c.channel === name).fn(params);
  const emit = (ev) => ctx.events.emit('run:event', { run_id: run.runId, ...ev });
  // the engine log while `fn` runs
  const logged = (fn) => {
    const lines = [];
    const orig = console.error;
    console.error = (...a) => lines.push(a.join(' '));
    try { fn(); } finally { console.error = orig; }
    return lines;
  };
  const draft = (source) => logged(() => {
    emit({ type: 'step.started', step_id: 'draft' });
    emit({ type: 'step.finished', step_id: 'draft', output: { source_text: source } });
  });
  const item = () => call('docs:list', { projectId: 'app' }).find((i) => i.item === ITEM);
  const read = () => call('docs:read', { projectId: 'app', item: ITEM, doc: 'intent', runId: run.runId });
  return { repo, run, runs, call, draft, item, read };
}

test('#800 a draft that misses a section: the log names it, docs:list and docs:read say the draft was not written and why', (t) => {
  const { runs, run, draft, item, read } = setup(t);
  const log = draft(MISSING);

  const line = log.find((l) => l.startsWith('Documents: the draft of'));
  assert.ok(line, `no log line: ${JSON.stringify(log)}`);
  assert.doesNotMatch(line, /\[object Object\]/);
  assert.match(line, /Problem/, line);

  const kept = JSON.parse(fs.readFileSync(path.join(runs, run.runId, 'docs-draft.json'), 'utf8'));
  assert.equal(kept.doc, 'intent');
  assert.ok(kept.problems.length > 0 && kept.problems.every((p) => typeof p === 'string'), JSON.stringify(kept));

  const listed = item();
  assert.equal(listed?.runId, run.runId);
  assert.ok(listed.draftRefused?.problems.some((p) => /Problem/.test(p)), JSON.stringify(listed));
  const doc = read();
  assert.deepEqual(doc.draftRefused?.problems, kept.problems);
  assert.match(doc.source.markdown, /To be written with the writer\./, 'the skeleton stays: nothing of the refused draft is written');
});

test('#800 Write the draft again (docs:apply-draft with the run) writes a draft that passes and drops the refusal', (t) => {
  const { repo, run, call, draft, item, read } = setup(t);
  draft(MISSING);
  const before = repo.head();

  const again = call('docs:apply-draft', { projectId: 'app', item: ITEM, doc: 'intent', source: MISSING, translation: null, runId: run.runId });
  assert.equal(again.commit, null);
  assert.ok(read().draftRefused, 'refused again: still said');

  const written = call('docs:apply-draft', { projectId: 'app', item: ITEM, doc: 'intent', source: GOOD, translation: null, runId: run.runId });
  assert.ok(written.commit, JSON.stringify(written.problems));
  assert.notEqual(repo.head(), before);
  assert.equal(read().draftRefused, undefined);
  assert.equal(item().draftRefused, undefined);
  assert.equal(read().source.markdown, GOOD);
});

test('#800 a draft that passes the lint is written and committed at the end of draft, with no refusal', (t) => {
  const { repo, draft, item, read } = setup(t);
  const log = draft(GOOD);
  assert.deepEqual(log.filter((l) => l.startsWith('Documents:')), []);
  assert.equal(read().source.markdown, GOOD);
  assert.match(repo.git('log', '-1', '--format=%s'), /draft the intent/);
  assert.equal(item().draftRefused, undefined);
});
