// #362 the Documents editor's change review follows the frozen frame C1 (craftorio-docs
// assets/issues/editor-redesign/C1.dc.html), on top of #326's one-at-a-time review (fronts/plan/views/docs/docs.js,
// docs-changes.js, docs-panels.js). Acceptance tests written before the fix: the real page in the renderer harness
// (packages/ui-kit/test/renderer-app-harness.js) with a fake window.api, as renderer-docs-changes-326.test.js.
//
// What C1 asks for and #326 left out (rehearsal 2026-12-06, stage K test):
// - before / after in the language shown: with PT shown, `docs-change-before` / `docs-change-after` hold the pt-BR
//   passage (docs:read-at answers `translation: { file, before, after }` beside the source's before / after);
// - the counter keeps its position: Looks good on change 1 of 2 shows "2 of 2" (not "1 of 1");
// - Enter = Looks good (outside a text field or a button), the hint shown in the review as in C1;
// - plurals in words: the section badge says "1 change to review" / "2 mudanças a revisar", never a bare number, and
//   no "N unreviewed" / "N não revisadas" badge is drawn in the editor;
// - one next step: with a change to review, Send to review is not the enabled filled step; it is disabled and says
//   why (its title) until none is left, then enabled;
// - the left column: the "Changes by request" list (v2 · unreviewed · hash) is not under the sections;
// - the view tabs follow C1 instead of "Edit | Diff | Preview"; the git view stays behind "Compare versions".
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp, text } = require('@craftorio/ui-kit/test/renderer-app-harness');

const ITEM = 'write-doc';
const doc = (title, req, r1, r2, design, open, d1) => [
  `# ${title}`, '', `## ${req}`, '', r1, '', r2, '', '## Design', '', design, '', `## ${open}`, '', d1, '',
].join('\n');
const EN = (r1, r2) => doc('Write doc', 'Requirements', r1, r2, 'The editor draws the document in a sandboxed page.', 'Open questions', '**D1. Offline list?** Should the list work offline?');
const PT = (r1, r2) => doc('Escrever doc', 'Requisitos', r1, r2, 'O editor desenha o documento numa página isolada.', 'Questões em aberto', '**D1. Lista offline?** A lista deve funcionar offline?');
const EN_R1 = '**R1. Documents screen.** The list of the work items and their documents.';
const EN_R1B = '**R1. Documents screen.** The list of the work items and their documents, also offline.';
const EN_R2 = '**R2. The living document.** The document is edited by request, one commit each.';
const EN_R2B = '**R2. The living document.** The document is edited by the writer, one commit per request.';
const PT_R1 = '**R1. Tela de documentos.** A lista dos itens de trabalho e seus documentos.';
const PT_R1B = '**R1. Tela de documentos.** A lista dos itens de trabalho e seus documentos, também offline.';
const PT_R2 = '**R2. O documento vivo.** O documento é editado por pedido, um commit cada.';
const PT_R2B = '**R2. O documento vivo.** O documento é editado pelo escritor, um commit por pedido.';
const BASE = EN(EN_R1, EN_R2);
const S1 = EN(EN_R1B, EN_R2);
const S2 = EN(EN_R1B, EN_R2B);
const PT_BASE = PT(PT_R1, PT_R2);
const PT_S1 = PT(PT_R1B, PT_R2);
const PT_S2 = PT(PT_R1B, PT_R2B);

const SPEC = `docs/work/${ITEM}/spec.md`;
const SPEC_PT = `docs/work/${ITEM}/spec.pt-BR.md`;
const CHANGES = [
  { commit: 'c1aaaaaaaa', messageId: 'req-1', subject: 'Apply the review note on #r1: Name the offline case.', files: [SPEC, SPEC_PT] },
  { commit: 'c2bbbbbbbb', messageId: 'req-2', subject: 'Say who edits the living document', files: [SPEC, SPEC_PT] },
];
const READS = {
  c1aaaaaaaa: { before: BASE, after: S1, translation: { file: SPEC_PT, before: PT_BASE, after: PT_S1 } },
  c2bbbbbbbb: { before: S1, after: S2, translation: { file: SPEC_PT, before: PT_S1, after: PT_S2 } },
};
const EDIT_GATE = { type: 'approval.requested', approval_id: 'a3', step_id: 'edit', edit: { agent: 'writer' } };

// the spec opened from its card while run r1 waits at the writer's edit gate, two writer changes unreviewed
async function withChanges({ lang = 'en', shown } = {}) {
  const state = { unreviewed: CHANGES.map((c) => c.commit) };
  const app = loadApp({
    storage: { 'craftorio.currentProject': 'p1' },
    api: {
      listProjects: async () => [{ id: 'p1', name: 'Project One', repo: 'https://github.com/o/r', folder: 'C:/repo' }],
      getSettings: async () => ({ lastProject: 'p1', ...(shown ? { language: { documents: shown === 'pt' ? 'pt-BR' : 'en' } } : {}) }), // #332 the document language is a preference
      listDocItems: async () => [{ item: ITEM, stage: 'design', runId: 'r1', runDoc: 'spec', docs: [
        { doc: 'intent', file: `docs/work/${ITEM}/intent.md`, status: 'accepted', translation: 'intent.pt-BR.md' },
        { doc: 'spec', file: SPEC, status: 'draft', translation: 'spec.pt-BR.md' },
      ] }],
      listActiveRuns: async () => [{ runId: 'r1', gates: [{ approval_id: 'a3', step_id: 'edit', edit: { agent: 'writer' } }] }],
      readDoc: async () => ({ item: ITEM, doc: 'spec', status: 'draft', source: { file: SPEC, markdown: S2 }, translation: { file: SPEC_PT, markdown: PT_S2 } }),
      listDocChanges: async () => ({ changes: CHANGES.map((c) => ({ ...c, undone: false })), unreviewed: [...state.unreviewed], base: 'abc123' }),
      readDocAt: async (project, item, d, commit) => ({ item, doc: d, commit, file: SPEC, ...READS[commit] }),
      markDocReviewed: async (runId, commit) => { state.unreviewed = state.unreviewed.filter((c) => c !== commit); return [commit]; },
      undoDocChange: async () => ({ commit: 'u1eeeeeeee' }),
      requestEdit: async () => ({ output: { source_text: 'x', reply: 'Done.' } }),
      applyDocRequest: async () => ({}),
      resolveApproval: async () => ({}),
    },
  });
  await app.boot();
  if (lang !== 'en') app.sandbox.I18n.setLanguage(lang);
  app.run("showView('docs')");
  await app.settle(10);
  await app.click('#docs-list', { dataset: { item: ITEM, docsOpen: 'spec', run: 'r1' } });
  await app.settle(10);
  await app.run(`DocsActions.follow('r1', ${JSON.stringify([EDIT_GATE])})`);
  await app.settle(10);
  return app;
}

// ---- reading the page (as renderer-docs-changes-326.test.js) ----------------------------------------------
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
const buttons = (html) => elementsWith(html, '<button').filter((b) => b.startsWith('<button'));
const sectionItem = (app, id) => byTestid(app, 'docs-section-item').find((h) => attrsOf(h)['data-docs-section'] === id) || '';
const bar = (app) => fragment(editorHtml(app), 'data-testid="docs-next-step-bar"');
// every Send to review button the bar draws (the filled step or a secondary one), with its state
const sendButtons = (app, label) => buttons(bar(app)).filter((b) => text(b) === label).map((b) => ({ disabled: 'disabled' in attrsOf(b), why: attrsOf(b).title || '', filled: /\bprimary\b/.test(attrsOf(b).class || '') }));

// ---- driving the page ----------------------------------------------------------------------------------
let clicks = 0;
async function pressAttrs(app, attrs) {
  const dataset = Object.fromEntries(Object.entries(attrs).filter(([k]) => k.startsWith('data-')).map(([k, v]) => [k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase()), v]));
  clicks += 1;
  await app.click(`#t-press-${clicks}`, { dataset, attrs, within: ['#docs-section-pane', '#docs-editor'] });
  await app.settle(10);
}
async function press(app, testid) {
  const html = byTestid(app, testid)[0] || '';
  assert.notEqual(html, '', `no ${testid} drawn`);
  await pressAttrs(app, Object.fromEntries(Object.entries(attrsOf(html)).filter(([k]) => k.startsWith('data-'))));
}

// ---- before / after in the language shown ------------------------------------------------------------------
test('#362 with PT shown, the change\'s before and after are the pt-BR passage, not the English one', async () => {
  const app = await withChanges({ lang: 'pt-BR', shown: 'pt' });
  assert.notEqual(review(app), '', 'no docs-change-review with PT shown');
  const before = inReview(app, 'docs-change-before');
  const after = inReview(app, 'docs-change-after');
  assert.match(after, /também offline/, `DEPOIS with PT shown: "${after}"`);
  assert.match(before, /A lista dos itens de trabalho/, `ANTES with PT shown: "${before}"`);
  assert.equal(/work items|also offline/.test(before + after), false, `English text with PT shown: "${before}" / "${after}"`);
});

// ---- the counter keeps its position ------------------------------------------------------------------------
test('#362 Looks good on change 1 of 2 shows "2 of 2", not "1 of 1"', async () => {
  const app = await withChanges();
  assert.equal(inReview(app, 'docs-change-counter'), '1 of 2');
  await press(app, 'docs-change-accept');
  assert.equal(inReview(app, 'docs-change-counter'), '2 of 2');
});

// ---- Enter = Looks good --------------------------------------------------------------------------------------
test('#362 Enter answers Looks good on the shown change, and the review shows the hint', async () => {
  const app = await withChanges();
  assert.match(text(review(app)), /Enter = looks good/i, `no Enter hint in the review: "${text(review(app))}"`);
  await app.key('Enter');
  await app.settle(10);
  assert.deepEqual(app.callsTo('markDocReviewed').map((a) => a[1]), ['c1aaaaaaaa'], 'Enter did not mark the change reviewed');
  assert.equal(inReview(app, 'docs-change-counter'), '2 of 2');
});

// ---- plurals in words ----------------------------------------------------------------------------------------
test('#362 pt-BR: the section badge says "2 mudanças a revisar", then "1 mudança a revisar"; no "não revisadas" badge', async () => {
  const app = await withChanges({ lang: 'pt-BR' });
  const badge = () => text(fragment(sectionItem(app, 'requisitos') || sectionItem(app, 'requirements'), 'data-testid="docs-section-pending"'));
  assert.equal(badge(), '2 mudanças a revisar');
  assert.match(text(bar(app)), /2 mudanças a revisar/);
  assert.equal(/não revisadas/.test(text(editorHtml(app))), false, 'a "N não revisadas" badge is drawn in the editor');
  await press(app, 'docs-change-accept');
  assert.equal(badge(), '1 mudança a revisar');
  assert.match(text(bar(app)), /1 mudança a revisar/);
});

test('#362 en: the section badge says "2 changes to review", then "1 change to review"', async () => {
  const app = await withChanges();
  const badge = () => text(fragment(sectionItem(app, 'requirements'), 'data-testid="docs-section-pending"'));
  assert.equal(badge(), '2 changes to review');
  await press(app, 'docs-change-accept');
  assert.equal(badge(), '1 change to review');
  assert.equal(/\bunreviewed\b/.test(text(editorHtml(app))), false, 'an "N unreviewed" badge is drawn in the editor');
});

// ---- one next step -------------------------------------------------------------------------------------------
// #366 rebased on #362: "Send to review" is gone (the review runs after the draft); the steps after the changes,
// "Review again" and the sign-off ("Go to the Plan" here, #384), wait the same way: disabled and saying why while changes
// are left (or not drawn, the change's review being the one filled step); once none is, the sign-off is the filled step,
// still off while the document's decision D1 has no answer (#384: the changes' reason first, then the decisions')
// #566: the writer's changes no longer hold the approve (approving marks them reviewed): the approve is the filled step
// with changes left too, off only for D1 (an open decision with no recommended option)
test('#362 the changes left to review do not hold the approve; only the open decision does', async () => {
  const app = await withChanges();
  const APPROVE = 'Approve the spec and write the plan'; // #566: the approve's new label
  const OFF_FOR_D1 = [{ disabled: true, why: '1 decision has no answer yet', filled: true }];
  assert.deepEqual(sendButtons(app, APPROVE).filter((b) => b.filled), OFF_FOR_D1, 'with 2 changes to review'); // #566: the changes' reason is gone
  await press(app, 'docs-change-accept');
  assert.deepEqual(sendButtons(app, APPROVE).filter((b) => b.filled), OFF_FOR_D1, 'with 1 change to review'); // #566: the changes' reason is gone
  await press(app, 'docs-change-accept');
  assert.deepEqual(sendButtons(app, APPROVE).filter((b) => b.filled), OFF_FOR_D1, 'once no change is left the sign-off is the filled step, off for the open decision');
  assert.equal(sendButtons(app, 'Send to review').length, 0, 'Send to review is back (#366)');
});

// ---- the left column -----------------------------------------------------------------------------------------
test('#362 the left column holds the sections and their counts, not the "Changes by request" list', async () => {
  const app = await withChanges();
  const left = [fragment(staticMarkup(app), 'id="docs-section-list"'), ...['#docs-section-items', '#docs-changes'].map((s) => String(app.el(s).innerHTML || ''))].join('\n');
  assert.equal(/data-docs-change="/.test(left), false, 'change cards (data-docs-change) under the sections');
  assert.equal(/Changes by request/.test(text(left)), false, `"Changes by request" under the sections: "${text(left).slice(0, 200)}"`);
});

// ---- the view tabs -------------------------------------------------------------------------------------------
test('#362 the view tabs follow C1, not "Edit | Diff | Preview"; the git view is behind "Compare versions"', async () => {
  const app = await withChanges();
  const tabs = buttons(editorHtml(app)).filter((b) => attrsOf(b).role === 'tab').map((b) => text(b));
  assert.notDeepEqual(tabs, ['Edit', 'Diff', 'Preview'], `the view tabs: ${tabs.join(' | ')}`);
  assert.equal(tabs.includes('Diff'), false, `a "Diff" tab: ${tabs.join(' | ')}`);
  assert.match(inReview(app, 'docs-change-git-view'), /^Compare versions/);
});
