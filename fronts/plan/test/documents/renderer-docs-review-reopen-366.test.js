// #366 a document opened after its review (the list's Open and edit, New item → Open, a reload): the editor shows the
// verdict docs:changes kept (`review`: { visit, output, reviewed }) with no review event on screen, marks it "before your
// changes" only when a change came after the commits the reviewer read (a note applied, a request), and the next step
// bar follows (the sign-off primary, Review again beside it only then). The real page in the renderer harness with a
// fake window.api (as write-doc-review-first-366 / renderer-docs-primary-action-263); only primitives are compared.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp, text } = require('@craftorio/ui-kit/test/renderer-app-harness');

const ITEM = 'write-doc';
const OUTPUT = { score: 7, summary: 'Clear problem; R2 is vague.', notes: [{ anchor: 'intent-problem', severity: 'minor', text: 'Name who exports the file.' }] };
const EDIT_GATE = {
  type: 'approval.requested', approval_id: 'a3', step_id: 'edit', edit: { agent: 'writer' },
  choices: [{ id: 'review_again', label: 'Review again' }, { id: 'accept', label: 'Accept intent' }, { id: 'stop', label: 'Stop without accepting' }],
};

// changes: docs:changes' commits; reviewed: the ones the recorded review read
async function reopened({ changes, reviewed, output = OUTPUT }) {
  const app = loadApp({
    storage: { 'craftorio.currentProject': 'p1' },
    api: {
      listProjects: async () => [{ id: 'p1', name: 'Project One', repo: 'https://github.com/o/r', folder: 'C:/repo' }],
      getSettings: async () => ({ lastProject: 'p1' }),
      listDocItems: async () => [{ item: ITEM, stage: 'intent', docs: [{ doc: 'intent', file: `docs/work/${ITEM}/intent.md`, status: 'draft', translation: null }] }],
      readDoc: async (_p, item, doc) => ({ item, doc, status: 'draft', source: { file: `docs/work/${item}/${doc}.md`, markdown: '# Doc\n\n## Problem\n\nText.\n' }, translation: null }),
      listDocChanges: async () => ({ changes, unreviewed: [], base: 'abc123', review: { visit: 1, output, reviewed } }),
      acceptDoc: async () => ({}),
      resolveApproval: async () => ({}),
    },
  });
  await app.boot();
  app.run("showView('docs')");
  await app.settle(10);
  app.run('confirmDialog = function () { return Promise.resolve(true); };');
  await app.run(`DocsActions.openDoc('${ITEM}', 'intent')`);
  await app.settle(10);
  // the run already waits at the edit gate: no step.finished of the review reaches this editor
  await app.run(`DocsActions.follow('r1', ${JSON.stringify([EDIT_GATE])})`);
  await app.settle(20);
  return app;
}

const html = (app, sel) => String(app.el(sel).innerHTML || '');
const markup = (app) => ['#docs-toolbar-box', '#docs-gate', '#docs-editor-head', '#docs-verdict', '#docs-notes'].map((s) => html(app, s)).join('\n');
// the visible labels of the elements whose open tag carries `mark`
function labelsOf(source, mark) {
  const out = [];
  for (let at = source.indexOf(mark); at >= 0; at = source.indexOf(mark, at + mark.length)) {
    const start = source.lastIndexOf('<', at);
    const tag = /^<([a-zA-Z][\w-]*)/.exec(source.slice(start))?.[1];
    const close = source.indexOf(`</${tag}>`, start);
    out.push(text(source.slice(start, close < 0 ? source.length : close + tag.length + 3)));
  }
  return out;
}

test('#366 a document reopened at the edit gate shows the recorded verdict: its score and the note pinned to its section', async () => {
  const app = await reopened({ changes: [{ commit: 'c1', subject: 'Shorten the problem' }], reviewed: ['c1'] });
  // with #329 the verdict is drawn in #docs-verdict (#567 "7 of 10"), the notes grouped by the section they are pinned to
  const verdict = html(app, '#docs-verdict');
  assert.match(verdict, /data-testid="docs-review-verdict"/);
  assert.match(text(verdict), /(^|[^\d.])7(\.0)? of 10/, 'the score 7 of 10 is not shown');
  const notes = html(app, '#docs-notes');
  assert.equal(text(notes).includes('Name who exports the file.'), true, 'the note is not shown');
  assert.match(notes, /data-docs-notes-group="problem"/, 'the note is not grouped under its section');
  assert.match(notes, /data-docs-section="problem"/, 'the note is not pinned to its section');
  // the note is still open, but a minor one: #566 no "Apply 1 note" ghost, and it does not hold the approve
  assert.deepEqual(labelsOf(markup(app), 'data-docs-primary'), ['Approve the intention and write the spec']); // #566: new label, no ghost
  const step = markup(app).match(/<button[^>]*data-testid="docs-next-step"[^>]*>/)?.[0] || '';
  assert.doesNotMatch(step, / disabled[ >]/, 'the approve is off for a minor note'); // #566: a minor note does not hold the approve
  assert.doesNotMatch(step, /title="1 open note"/); // #566: no "N open notes" reason
});

// the assertions on the sign-off use a review whose note is no longer open (with an open note the sign-off waits for it)
const NO_NOTES = { ...OUTPUT, notes: [] };

test('#366 reopened with no change since the review: the sign-off is the primary, no "before your changes", no Review again', async () => {
  const app = await reopened({ changes: [{ commit: 'c1', subject: 'Shorten the problem' }], reviewed: ['c1'], output: NO_NOTES });
  const marker = app.sandbox.I18n.t('docs.review_before_changes');
  assert.match(html(app, '#docs-verdict'), /data-testid="docs-review-verdict"/);
  assert.deepEqual(labelsOf(markup(app), 'data-docs-primary'), ['Approve the intention and write the spec']); // #566: new label
  assert.equal(markup(app).includes(marker), false);
  assert.equal(labelsOf(markup(app), 'data-docs-gate="review_again"').length, 0);
});

test('#366 reopened after a note applied since the review (a commit the reviewer did not read): "before your changes" and Review again beside the sign-off', async () => {
  const app = await reopened({ changes: [{ commit: 'c1', subject: 'Shorten the problem' }, { commit: 'c2', subject: 'Name who exports the file' }], reviewed: ['c1'], output: NO_NOTES });
  const marker = app.sandbox.I18n.t('docs.review_before_changes');
  const verdict = html(app, '#docs-verdict');
  assert.equal(verdict.includes(marker), true, `"${marker}" not shown in the verdict`);
  assert.match(verdict, /data-testid="docs-review-stale"/);
  assert.deepEqual(labelsOf(markup(app), 'data-docs-primary'), ['Approve the intention and write the spec']); // #566: new label
  assert.deepEqual(labelsOf(markup(app), 'data-docs-gate="review_again"'), ['Review again']);
});
