// #569 every change counted "to review" can be reached (fronts/plan/views/docs/docs-changes.js, docs.js): the
// exploratory test of 2026-12-10 saw "1 change to review" that no section showed, and "Review the next change" did
// nothing (the way out hidden in Compare versions › Mark reviewed), which blocked the sign-off.
// - a change of the pt-BR translation alone is reviewed in its section, its pt-BR text before and after;
// - a change no section of the text shows (the front matter alone) is opened by "Review the next change" in
//   Compare versions, where its Mark reviewed is.
// The real page in the renderer harness (packages/ui-kit/test/renderer-app-harness.js) with a fake window.api.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp, text } = require('@craftorio/ui-kit/test/renderer-app-harness');

const ITEM = 'write-doc';
const SPEC = `docs/work/${ITEM}/spec.md`;
const SPEC_PT = `docs/work/${ITEM}/spec.pt-BR.md`;
const EN = ['# Write doc', '', '## Requirements', '', '**R1. List.** The screen lists the items.', '', '## Design', '', 'A table.', ''].join('\n');
const PT = (r1) => ['# Escrever doc', '', '## Requisitos', '', r1, '', '## Design', '', 'Uma tabela.', ''].join('\n');
const PT_BEFORE = PT('**R1. Lista.** A tela lista os itens.');
const PT_AFTER = PT('**R1. Lista.** A tela mostra os itens.');
const FM = (status) => `---\nitem: ${ITEM}\nstage: spec\nstatus: ${status}\n---\n\n`;
const EDIT_GATE = { type: 'approval.requested', approval_id: 'a3', step_id: 'edit', edit: { agent: 'writer' } };

// the spec opened while run r1 waits at the writer's edit gate, its one change still to review
async function withChange(change, read) {
  const state = { unreviewed: [change.commit] };
  const app = loadApp({
    storage: { 'craftorio.currentProject': 'p1' },
    api: {
      listProjects: async () => [{ id: 'p1', name: 'Project One', repo: 'https://github.com/o/r', folder: 'C:/repo' }],
      getSettings: async () => ({ lastProject: 'p1' }),
      listDocItems: async () => [{ item: ITEM, stage: 'design', runId: 'r1', runDoc: 'spec', docs: [
        { doc: 'intent', file: `docs/work/${ITEM}/intent.md`, status: 'accepted', translation: 'intent.pt-BR.md' },
        { doc: 'spec', file: SPEC, status: 'draft', translation: 'spec.pt-BR.md' },
      ] }],
      listActiveRuns: async () => [{ runId: 'r1', gates: [{ approval_id: 'a3', step_id: 'edit', edit: { agent: 'writer' } }] }],
      readDoc: async () => ({ item: ITEM, doc: 'spec', status: 'draft', source: { file: SPEC, markdown: read.after }, translation: { file: SPEC_PT, markdown: read.translation?.after || PT_BEFORE } }),
      listDocChanges: async () => ({ changes: [{ ...change, undone: false }], unreviewed: [...state.unreviewed], base: 'abc123' }),
      readDocAt: async (project, item, d, commit) => ({ item, doc: d, commit, file: SPEC, ...read }),
      markDocReviewed: async (runId, commit) => { state.unreviewed = state.unreviewed.filter((c) => c !== commit); return [commit]; },
      undoDocChange: async () => ({ commit: 'u1eeeeeeee' }),
      requestEdit: async () => ({ output: { source_text: 'x', reply: 'Done.' } }),
      applyDocRequest: async () => ({}),
      resolveApproval: async () => ({}),
    },
  });
  await app.boot();
  app.run("showView('docs')");
  await app.settle(10);
  await app.click('#docs-list', { dataset: { item: ITEM, docsOpen: 'spec', run: 'r1' } });
  await app.settle(10);
  await app.run(`DocsActions.follow('r1', ${JSON.stringify([EDIT_GATE])})`);
  await app.settle(10);
  return app;
}

const editorHtml = (app) => [...app.elements].filter(([k]) => /^#docs-/.test(k)).map(([, e]) => String(e.innerHTML || '')).join('\n');
const has = (app, testid) => editorHtml(app).includes(`data-testid="${testid}"`);
const between = (html, testid) => {
  const at = html.indexOf(`data-testid="${testid}"`);
  return at < 0 ? '' : text(html.slice(html.indexOf('>', at) + 1, html.indexOf('</p>', at)));
};
// the next step bar's "Review the next change" (data-docs-primary="next_change") pressed
async function reviewNext(app) {
  assert.match(editorHtml(app), /data-docs-primary="next_change"/, 'no "Review the next change" in the next step bar');
  await app.click('#t-next', { dataset: { docsPrimary: 'next_change' }, attrs: { 'data-docs-primary': 'next_change' }, within: ['#docs-section-pane', '#docs-editor'] });
  await app.settle(10);
}

test('#569 a change of the translation alone is reviewed in its section, its pt-BR text before and after', async () => {
  const change = { commit: 'c1aaaaaaaa', messageId: 'req-1', subject: 'Say that the screen shows the items', files: [SPEC_PT] };
  const app = await withChange(change, { before: EN, after: EN, translation: { file: SPEC_PT, before: PT_BEFORE, after: PT_AFTER } });
  if (!has(app, 'docs-change-review')) await reviewNext(app);
  assert.equal(has(app, 'docs-change-review'), true, 'the change to review is shown in no section');
  const html = editorHtml(app);
  assert.match(between(html, 'docs-change-after'), /mostra os itens/, 'the translation\'s new text is not shown');
  assert.match(between(html, 'docs-change-before'), /lista os itens/, 'the translation\'s old text is not shown');
});

// #566: "Review the next change" is gone and the writer's changes no longer hold the approve: a change no section shows
// cannot block the sign-off
test('#569 a change no section shows (the front matter alone) does not block the sign-off', async () => {
  const change = { commit: 'c2bbbbbbbb', messageId: 'req-2', subject: 'Set the status', files: [SPEC] };
  const app = await withChange(change, { before: FM('draft') + EN, after: FM('review') + EN, translation: null });
  assert.equal(has(app, 'docs-change-review'), false);
  assert.doesNotMatch(editorHtml(app), /data-docs-primary="next_change"/); // #566: no "Review the next change"
  const step = /<button[^>]*data-testid="docs-next-step"[^>]*>([\s\S]*?)<\/button>/.exec(editorHtml(app));
  assert.ok(step, 'no main button in the next step bar');
  assert.equal(text(step[1]), 'Approve the spec and write the plan'); // #566: the approve is the main button
  assert.doesNotMatch(step[0], / disabled[ >]/, 'the change left blocks the sign-off'); // #566: changes no longer hold the approve
});
