// #326 the Documents editor reviews the writer's changes one at a time, before and after as text (Plan & Design ›
// Documents, fronts/plan/views/docs/docs.js with docs-changes.js and docs-diff.js), on the sections layout of #325.
// Acceptance tests written before the code: the real page in the renderer harness
// (packages/ui-kit/test/renderer-app-harness.js) with a fake window.api (docs:list-changes, docs:read-at,
// docs:undo-change, docs:mark-reviewed kept in step with the answers).
//
// The contract (the developer renders exactly these; data-testid on each):
// - `docs-change-review`: in the section pane (#docs-section-pane), the chosen section's changes still to review, one
//   at a time, oldest first; absent when the section has none;
// - `docs-change-title`: the change named in plain words, "<request kind> · <section title>" (a review note in
//   pt-BR: "Nota do revisor · …"), never the raw request subject;
// - `docs-change-counter`: "1 of N" / "1 de N" (N the section's changes still to review);
// - `docs-change-before` / `docs-change-after`: the passage before and after as rendered text (no `**`, no `#`), the
//   changed words inside `<mark>` elements, the unchanged words not marked;
// - `docs-change-accept` ("Looks good" / "Está bom"), `docs-change-undo` ("Undo" / "Desfazer"), `docs-change-adjust`
//   ("Ask for an adjustment" / "Pedir ajuste"): buttons; their click is wired by their own data-* attributes (this
//   test replays a click carrying every data-* attribute the drawn button has, inside #docs-section-pane and
//   #docs-editor); Looks good marks the change reviewed (docs:mark-reviewed with the run and the commit), Undo reverts
//   it (docs:undo-change with the project, the commit and the run), both then show the next change; Ask for an
//   adjustment opens the writer drawer with the changed passage as the selection;
// - `docs-change-git-view`: a discreet link (not a primary button) back to the old Diff view (the Diff tab);
// - `docs-section-pending`: inside a section's item of the section list, how many changes it still has to review;
//   absent (or 0) when none;
// - `docs-changes-remaining`: inside #docs-next-step-bar, how many changes remain to review before Send to review.
// A change that only records the option the person chose (subject "Record the chosen option for <D>: …") enters
// reviewed: it counts nowhere.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp, text } = require('@craftorio/ui-kit/test/renderer-app-harness');

const ITEM = 'write-doc';
const BASE = [
  '# Write doc',
  '',
  '## Requirements',
  '',
  '**R1. Documents screen.** The list of the work items and their documents.',
  '',
  '**R2. The living document.** The document is edited by request, one commit each.',
  '',
  '## Design',
  '',
  'The editor draws the document in a sandboxed page.',
  '',
  '## Open questions',
  '',
  '**D1. Offline list?** Should the list work offline? **Recommended:** yes.',
  '',
].join('\n');
const S1 = BASE.replace('and their documents.', 'and their documents, also offline.');
const S2 = S1.replace('edited by request, one commit each.', 'edited by the writer, one commit per request.');
const S3 = S2.replace('Should the list work offline? **Recommended:** yes.', 'The list works offline. **Chosen:** yes.');
const SPEC_PT = [
  '# Escrever doc', '', '## Requisitos', '',
  '**R1. Tela de documentos.** A lista dos itens de trabalho e seus documentos, também offline.', '',
  '**R2. O documento vivo.** O documento é editado pelo escritor, um commit por pedido.', '',
  '## Design', '', 'O editor desenha o documento numa página isolada.', '',
  '## Questões em aberto', '', '**D1. Lista offline?** A lista funciona offline. **Escolhido:** sim.', '',
].join('\n');

const CHANGES = [
  { commit: 'c1aaaaaaaa', messageId: 'req-1', subject: 'Apply the review note on #r1: Name the offline case.', files: [`docs/work/${ITEM}/spec.md`] },
  { commit: 'c2bbbbbbbb', messageId: 'req-2', subject: 'Say who edits the living document', files: [`docs/work/${ITEM}/spec.md`] },
  { commit: 'c3cccccccc', messageId: 'req-3', subject: 'Record the chosen option for D1: yes', files: [`docs/work/${ITEM}/spec.md`] },
];
const READS = {
  c1aaaaaaaa: { before: BASE, after: S1 },
  c2bbbbbbbb: { before: S1, after: S2 },
  c3cccccccc: { before: S2, after: S3 },
};
const EDIT_GATE = { type: 'approval.requested', approval_id: 'a3', step_id: 'edit', edit: { agent: 'writer' } };

// the spec opened from its card while run r1 waits at the edit gate, the three changes unreviewed; the fake
// channels keep the queue and the undone changes in step with the answers
async function withChanges({ lang = 'en', changes = CHANGES, reads = READS, source = S3 } = {}) {
  const state = { unreviewed: changes.map((c) => c.commit), undone: [] };
  const app = loadApp({
    storage: { 'craftorio.currentProject': 'p1' },
    api: {
      listProjects: async () => [{ id: 'p1', name: 'Project One', repo: 'https://github.com/o/r', folder: 'C:/repo' }],
      getSettings: async () => ({ lastProject: 'p1' }),
      listDocItems: async () => [{ item: ITEM, stage: 'design', runId: 'r1', runDoc: 'spec', docs: [
        { doc: 'intent', file: `docs/work/${ITEM}/intent.md`, status: 'accepted', translation: 'intent.pt-BR.md' },
        { doc: 'spec', file: `docs/work/${ITEM}/spec.md`, status: 'draft', translation: 'spec.pt-BR.md' },
      ] }],
      listActiveRuns: async () => [{ runId: 'r1', gates: [{ approval_id: 'a3', step_id: 'edit', edit: { agent: 'writer' } }] }],
      readDoc: async () => ({ item: ITEM, doc: 'spec', status: 'draft', source: { file: `docs/work/${ITEM}/spec.md`, markdown: source }, translation: { file: `docs/work/${ITEM}/spec.pt-BR.md`, markdown: SPEC_PT } }),
      listDocChanges: async () => ({
        changes: changes.map((c) => ({ ...c, undone: state.undone.includes(c.commit) })),
        unreviewed: state.unreviewed.filter((c) => !state.undone.includes(c)),
        base: 'abc123',
      }),
      readDocAt: async (project, item, doc, commit) => ({ item, doc, commit, file: `docs/work/${ITEM}/spec.md`, ...reads[commit] }),
      markDocReviewed: async (runId, commit) => { state.unreviewed = state.unreviewed.filter((c) => c !== commit); return [commit]; },
      undoDocChange: async (project, commit) => { state.undone.push(commit); return { commit: 'u1eeeeeeee' }; },
      requestEdit: async () => ({ output: { source_text: 'x', reply: 'Done.' } }),
      applyDocRequest: async () => ({}),
      resolveApproval: async () => ({}),
    },
  });
  await app.boot();
  if (lang !== 'en') app.sandbox.I18n.setLanguage(lang);
  app.run("showView('docs')");
  await app.settle(10);
  mirrorStaticHidden(app);
  await app.click('#docs-list', { dataset: { item: ITEM, docsOpen: 'spec', run: 'r1' } });
  await app.settle(10);
  await app.run(`DocsActions.follow('r1', ${JSON.stringify([EDIT_GATE])})`);
  await app.settle(10);
  return app;
}

// ---- reading the page (as renderer-docs-sections-325.test.js) ------------------------------------------
function elementAt(html, start) {
  const tag = /^<([a-zA-Z][\w-]*)/.exec(html.slice(start))?.[1];
  if (!tag) return '';
  const re = new RegExp(`<(/?)${tag}(?=[\\s>/])[^>]*>`, 'g');
  re.lastIndex = start;
  let depth = 0;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    if (m[1]) depth -= 1;
    else if (!m[0].endsWith('/>') && !/^<(input|img|br|hr)\b/i.test(m[0])) depth += 1;
    if (depth === 0) return html.slice(start, m.index + m[0].length);
  }
  return html.slice(start);
}
function elementsWith(html, mark) {
  const out = [];
  let from = 0;
  for (;;) {
    const at = html.indexOf(mark, from);
    if (at < 0) return out;
    const el = elementAt(html, html.lastIndexOf('<', at));
    if (el) out.push(el);
    from = at + mark.length;
  }
}
const fragment = (html, mark) => elementsWith(html, mark)[0] || '';
const openTag = (html) => html.slice(0, html.indexOf('>') + 1);
function attrsOf(html) {
  const attrs = {};
  for (const m of openTag(html).replace(/^<[\w-]+/, '').replace(/\/?>$/, '').matchAll(/([\w:-]+)(?:="([^"]*)")?/g)) attrs[m[1]] = m[2] ?? '';
  return attrs;
}
const staticMarkup = (app) => String(app.defs.get('docs')?.markup || '');
const NOT_EDITOR = /^#docs-(new|list|intents|filters|views|sort|lead|chat)/;
const editorElements = (app) => [...app.elements].filter(([k]) => /^#docs-/.test(k) && !NOT_EDITOR.test(k)).map(([, e]) => e);
const editorHtml = (app) => [fragment(staticMarkup(app), 'id="docs-editor-area"'), ...editorElements(app).map((e) => String(e.innerHTML || ''))].join('\n');
const byTestid = (app, id) => elementsWith(editorHtml(app), `data-testid="${id}"`);
const review = (app) => byTestid(app, 'docs-change-review')[0] || '';
const inReview = (app, id) => text(fragment(review(app), `data-testid="${id}"`));
const marks = (html) => [...String(html).matchAll(/<mark\b[^>]*>([\s\S]*?)<\/mark>/g)].map((m) => text(m[1])).join(' | ');

// each section item's id and its pending count ('' when it shows none)
function pendingBySection(app) {
  const out = {};
  for (const html of byTestid(app, 'docs-section-item')) {
    const id = attrsOf(html)['data-docs-section'] || '';
    out[id] = text(fragment(html, 'data-testid="docs-section-pending"'));
  }
  return out;
}
const count = (s) => (s === '' ? 0 : Number((/\d+/.exec(s) || ['NaN'])[0]));
const remaining = (app) => {
  const bar = fragment(editorHtml(app), 'data-testid="docs-next-step-bar"');
  return text(fragment(bar, 'data-testid="docs-changes-remaining"')) || String(app.el('#docs-changes-remaining').textContent || '').trim();
};

function mirrorStaticHidden(app) {
  const tag = openTag(fragment(staticMarkup(app), 'id="docs-writer-drawer"'));
  if (tag && 'hidden' in attrsOf(tag)) {
    const el = app.el('#docs-writer-drawer');
    el.hidden = true;
    el.attrs.hidden = '';
  }
}
const drawerOpen = (app) => {
  const el = app.el('#docs-writer-drawer');
  return fragment(staticMarkup(app), 'id="docs-writer-drawer"') !== '' && el.hidden === false && !('hidden' in el.attrs) && !el.classList.contains('hidden');
};
const chipText = (app) => text(fragment([...app.elements.values(), ...app.created].map((e) => String(e.innerHTML || '')).join('\n'), 'data-testid="doc-selection-chip"'));
const currentTab = (app) => {
  const html = editorHtml(app);
  return [...html.matchAll(/<button\b[^>]*>/gi)].map((m) => attrsOf(m[0])).filter((a) => a.role === 'tab' && a['aria-selected'] === 'true').map((a) => a['data-docs-tab']);
};

// ---- driving the page ----------------------------------------------------------------------------------
// a click on the drawn control `testid` of the review: a fresh element carrying every data-* attribute it has
let clicks = 0;
async function press(app, testid) {
  const html = byTestid(app, testid)[0] || '';
  assert.notEqual(html, '', `no ${testid} drawn`);
  const attrs = Object.fromEntries(Object.entries(attrsOf(html)).filter(([k]) => k.startsWith('data-')));
  const dataset = Object.fromEntries(Object.entries(attrs).map(([k, v]) => [k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase()), v]));
  clicks += 1;
  await app.click(`#t-press-${clicks}`, { dataset, attrs, within: ['#docs-section-pane', '#docs-editor'] });
  await app.settle(10);
}

// ---- one change at a time ------------------------------------------------------------------------------
test('#326 the section pane shows the first change to review, named in plain words, with "1 of 2" and its three answers', async () => {
  const app = await withChanges();
  assert.notEqual(review(app), '', 'no docs-change-review in the section pane');
  const title = inReview(app, 'docs-change-title');
  assert.match(title, /^.+ · Requirements$/, `title "${title}"`);
  assert.equal(title.includes('Apply the review note'), false, `the raw subject is the title: "${title}"`);
  assert.equal(inReview(app, 'docs-change-counter'), '1 of 2');
  assert.deepEqual(['docs-change-accept', 'docs-change-undo', 'docs-change-adjust'].map((id) => inReview(app, id)), ['Looks good', 'Undo', 'Ask for a change']); // #566: "Ask for an adjustment" renamed "Ask for a change"
});

test('#326 in pt-BR: "Nota do revisor · …", "1 de 2", Está bom, Desfazer, Pedir ajuste', async () => {
  const app = await withChanges({ lang: 'pt-BR' });
  assert.equal(inReview(app, 'docs-change-title').startsWith('Nota do revisor · '), true, inReview(app, 'docs-change-title'));
  assert.equal(inReview(app, 'docs-change-counter'), '1 de 2');
  assert.deepEqual(['docs-change-accept', 'docs-change-undo', 'docs-change-adjust'].map((id) => inReview(app, id)), ['Está bom', 'Desfazer', 'Pedir uma mudança']); // #566: "Pedir ajuste" renamed "Pedir uma mudança"
});

test('#326 before and after are rendered text, only the changed words marked', async () => {
  const app = await withChanges();
  const before = fragment(review(app), 'data-testid="docs-change-before"');
  const after = fragment(review(app), 'data-testid="docs-change-after"');
  assert.equal(text(after).includes('The list of the work items'), true, text(after));
  assert.equal(text(before).includes('The list of the work items'), true, text(before));
  for (const side of [text(before), text(after)]) assert.equal(/\*\*|(^|\s)#/.test(side), false, `markdown left in "${side}"`);
  assert.match(marks(after), /offline/, 'the added words are not marked');
  assert.equal(/work items|Documents screen/.test(marks(after) + marks(before)), false, `unchanged words marked: ${marks(after)} / ${marks(before)}`);
  assert.equal(marks(before).includes('offline'), false, marks(before));
});

test('#326 Looks good marks the change reviewed and moves to the next one; the counts go down', async () => {
  const app = await withChanges();
  const first = inReview(app, 'docs-change-title');
  await press(app, 'docs-change-accept');
  assert.deepEqual(app.callsTo('markDocReviewed').map((a) => [a[0], a[1]]), [['r1', 'c1aaaaaaaa']]);
  const next = inReview(app, 'docs-change-title');
  assert.notEqual(next, first, 'the review did not move to the next change');
  assert.match(next, / · Requirements$/, next);
  assert.equal(count(pendingBySection(app).requirements), 1);
  assert.equal(count(remaining(app)), 1, `remaining "${remaining(app)}"`);
});

test('#326 once every change of the section is answered, nothing is left to review there', async () => {
  const app = await withChanges();
  await press(app, 'docs-change-accept');
  await press(app, 'docs-change-accept');
  assert.deepEqual(app.callsTo('markDocReviewed').map((a) => a[1]), ['c1aaaaaaaa', 'c2bbbbbbbb']);
  assert.equal(byTestid(app, 'docs-change-accept').length, 0, 'an answer is still offered');
  assert.equal(count(pendingBySection(app).requirements), 0);
  assert.equal(count(remaining(app)), 0, `remaining "${remaining(app)}"`);
});

test('#326 Undo reverts the change through docs:undo-change and moves to the next one', async () => {
  const app = await withChanges();
  const first = inReview(app, 'docs-change-title');
  await press(app, 'docs-change-undo');
  assert.deepEqual(app.callsTo('undoDocChange').map((a) => Array.from(a).join('|')), ['p1|c1aaaaaaaa|r1']);
  assert.equal(app.callsTo('markDocReviewed').length, 0, 'Undo marked the change reviewed');
  assert.notEqual(inReview(app, 'docs-change-title'), first, 'the undone change is still shown');
  assert.equal(count(pendingBySection(app).requirements), 1);
});

test('#326 Ask for an adjustment opens the writer drawer with the changed passage', async () => {
  const app = await withChanges();
  assert.equal(drawerOpen(app), false, 'the drawer is open before the click');
  await press(app, 'docs-change-adjust');
  assert.equal(drawerOpen(app), true, 'the writer drawer did not open');
  assert.equal(chipText(app).includes('also offline'), true, `the selection: "${chipText(app)}"`);
  assert.equal(app.callsTo('markDocReviewed').length + app.callsTo('undoDocChange').length, 0);
});

// ---- the counts ------------------------------------------------------------------------------------------
test('#326 the section list says how many changes each section still has; a chosen option counts nowhere', async () => {
  const app = await withChanges();
  const p = pendingBySection(app);
  assert.deepEqual(Object.keys(p), ['requirements', 'design', 'open-questions']);
  assert.deepEqual([count(p.requirements), count(p.design), count(p['open-questions'])], [2, 0, 0]);
});

test('#326 the next-step bar says how many changes remain before the sign-off', async () => {
  const app = await withChanges();
  assert.notEqual(remaining(app), '', 'no docs-changes-remaining in the next-step bar');
  assert.equal(count(remaining(app)), 2, `remaining "${remaining(app)}"`);
});

// ---- the old view ----------------------------------------------------------------------------------------
test('#326 a discreet link in the review opens the git-like Diff view', async () => {
  const app = await withChanges();
  const link = fragment(review(app), 'data-testid="docs-change-git-view"');
  assert.notEqual(link, '', 'no docs-change-git-view in the review');
  assert.equal(String(attrsOf(link).class || '').split(/\s+/).includes('primary'), false, 'the link is a primary button');
  await press(app, 'docs-change-git-view');
  assert.deepEqual(currentTab(app), ['diff']);
});

// ---- review findings (edge cases) ------------------------------------------------------------------------
// the chat's submit, as renderer-docs-sections-325.test.js sends a request from the writer's drawer
async function sendFromChat(app, message, sent) {
  const input = app.el('[data-testid="agent-chat-input"]');
  for (const fn of [...(app.el('[data-agent-chat-form]').listeners.submit || [])].reverse()) {
    input.value = message;
    fn({ type: 'submit', preventDefault() {} });
    await app.settle(10);
    if (sent()) return;
  }
}
const unescape = (s) => String(s).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const squash = (s) => String(s).replace(/\s+/g, ' ').trim();
// the full selected text the chip holds (its title: the visible text may be cut)
const chipSelection = (app) => unescape(attrsOf(fragment([...app.elements.values(), ...app.created].map((e) => String(e.innerHTML || '')).join('\n'), 'data-testid="doc-selection-chip"')).title || '');

test('#326 Ask for an adjustment on a change of two paragraphs: the chip holds exactly the passage sent to the writer', async () => {
  const both = BASE.replace('and their documents.', 'and their documents, also offline.').replace('edited by request, one commit each.', 'edited by the writer, one commit per request.');
  const app = await withChanges({
    changes: [{ commit: 'c4dddddddd', messageId: 'req-4', subject: 'Tighten both requirements', files: [`docs/work/${ITEM}/spec.md`] }],
    reads: { c4dddddddd: { before: BASE, after: both } },
    source: both,
  });
  await press(app, 'docs-change-adjust');
  const chip = chipSelection(app);
  assert.notEqual(chip, '', 'no selection chip after Ask for an adjustment');
  await sendFromChat(app, 'Shorter, please.', () => app.callsTo('requestEdit').length > 0);
  const calls = app.callsTo('requestEdit');
  assert.equal(calls.length, 1, `requestEdit calls: ${calls.length}`);
  const line = String(calls[0][2]).split('\n').find((l) => l.startsWith('{') && l.includes('"passage"')) || '{}';
  const passage = String(JSON.parse(line).passage || '');
  assert.notEqual(passage, '', 'no selection payload in the request');
  assert.equal(squash(chip), squash(passage), `chip "${squash(chip)}" vs sent passage "${squash(passage)}"`);
});

// the passage the writer receives for the chip's selection (the request's JSON payload line), '' when none was sent
async function sendAndReadPassage(app) {
  await sendFromChat(app, 'Shorter, please.', () => app.callsTo('requestEdit').length > 0);
  const calls = app.callsTo('requestEdit');
  if (!calls.length) return null;
  const line = String(calls[0][2]).split('\n').find((l) => l.startsWith('{') && l.includes('"passage"')) || '{}';
  return String(JSON.parse(line).passage || '');
}
async function chooseSection(app, id) {
  clicks += 1;
  await app.click(`#t-section-${clicks}`, { dataset: { docsSection: id, testid: 'docs-section-item' }, attrs: { 'data-docs-section': id, 'data-testid': 'docs-section-item' }, within: ['#docs-section-list', '#docs-editor'] });
  await app.settle(10);
}
const chipDrawn = (app) => fragment([...app.elements.values(), ...app.created].map((e) => String(e.innerHTML || '')).join('\n'), 'data-testid="doc-selection-chip"') !== '';

test('#326 Ask for an adjustment on a change that emptied its section: never an empty selection, and sending does not fail', async () => {
  const emptied = S1.replace('The editor draws the document in a sandboxed page.\n\n', '');
  const app = await withChanges({
    changes: [{ commit: 'c7aaaaaaaa', messageId: 'req-7', subject: 'Empty the design section', files: [`docs/work/${ITEM}/spec.md`] }],
    reads: { c7aaaaaaaa: { before: S1, after: emptied } },
    source: emptied,
  });
  await chooseSection(app, 'design');
  assert.notEqual(review(app), '', 'no review for the emptied Design section');
  await press(app, 'docs-change-adjust');
  if (!chipDrawn(app)) return; // no selection made: nothing to send, nothing empty
  assert.notEqual(chipSelection(app).trim(), '', 'an empty selection in the chip');
  const passage = await sendAndReadPassage(app);
  assert.notEqual(passage, null, 'the request with the chip\'s selection was not sent');
  assert.notEqual(passage.trim(), '', 'an empty passage sent to the writer');
});

test('#326 Ask for an adjustment when the changed passage is no longer in the document: the chip still holds the passage sent', async () => {
  // the file moved on after the change (R1 rewritten again): the change's first line is not found in the source
  const moved = S1.replace('The list of the work items and their documents, also offline.', 'Every work item with its documents, offline too.');
  const app = await withChanges({
    changes: [{ commit: 'c8bbbbbbbb', messageId: 'req-8', subject: 'Say it works offline', files: [`docs/work/${ITEM}/spec.md`] }],
    reads: { c8bbbbbbbb: { before: BASE, after: S1 } },
    source: moved,
  });
  await press(app, 'docs-change-adjust');
  const chip = chipSelection(app);
  assert.notEqual(chip.trim(), '', 'no selection after Ask for an adjustment');
  const passage = await sendAndReadPassage(app);
  assert.notEqual(passage, null, 'the request was not sent');
  assert.equal(squash(chip), squash(passage), `chip "${squash(chip)}" vs sent passage "${squash(passage)}"`);
  assert.equal(passage.includes('## '), false, `the passage holds a heading: "${passage}"`);
});

test('#326 opening the Diff tab from a change card of Changes by request hides the one-at-a-time review', async () => {
  const app = await withChanges();
  assert.notEqual(review(app), '', 'no review before opening the card');
  clicks += 1;
  await app.click(`#t-press-${clicks}`, { dataset: { docsChange: 'c1aaaaaaaa' }, attrs: { 'data-docs-change': 'c1aaaaaaaa' }, within: ['#docs-editor'] });
  await app.settle(10);
  assert.deepEqual(currentTab(app), ['diff']);
  assert.equal(byTestid(app, 'docs-change-review').length, 0, 'the review is still drawn over the Diff tab');
});

test('#326 a section whose only change is a chosen option is not "with changes" and is not counted as unreviewed', async () => {
  const app = await withChanges();
  const item = byTestid(app, 'docs-section-item').find((h) => attrsOf(h)['data-docs-section'] === 'open-questions') || '';
  assert.notEqual(item, '', 'no open-questions item in the section list');
  assert.notEqual(attrsOf(item)['data-state'] || '', 'changes', 'a chosen option shows the section with changes to review');
  await press(app, 'docs-change-git-view');
  const unreviewed = text(byTestid(app, 'doc-unreviewed-count')[0] || '');
  assert.notEqual(unreviewed, '', 'no doc-unreviewed-count in the Diff tab');
  assert.equal(count(unreviewed), 2, `doc-unreviewed-count "${unreviewed}"`);
});

test('#326 a change that removes a whole section or only changes the # title still counts in the remaining changes', async () => {
  const removed = S1.replace('## Design\n\nThe editor draws the document in a sandboxed page.\n\n', '');
  const retitled = removed.replace('# Write doc', '# Write the doc');
  const app = await withChanges({
    changes: [
      { commit: 'c5eeeeeeee', messageId: 'req-5', subject: 'Drop the design section', files: [`docs/work/${ITEM}/spec.md`] },
      { commit: 'c6ffffffff', messageId: 'req-6', subject: 'Rename the document', files: [`docs/work/${ITEM}/spec.md`] },
    ],
    reads: { c5eeeeeeee: { before: S1, after: removed }, c6ffffffff: { before: removed, after: retitled } },
    source: retitled,
  });
  assert.equal(count(remaining(app)), 2, `remaining "${remaining(app)}"`);
});
