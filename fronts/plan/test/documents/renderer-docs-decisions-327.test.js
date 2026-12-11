// #327 the Documents editor's open decisions as option cards, recorded in ONE writer pass (Plan & Design › Documents,
// fronts/plan/views/docs/docs.js with docs-decisions.js), on the sections layout of #325 and the change review of
// #326. Acceptance tests written before the code: the real page in the renderer harness
// (packages/ui-kit/test/renderer-app-harness.js) with a fake window.api.
//
// The contract (the developer renders exactly these; the markup of the cards is DocsDecisions.cardsHtml's, see
// docs-decisions-327.test.js):
// - with a write-doc run waiting at its edit gate and the section holding the open decisions chosen, the editor
//   (#docs-section-pane) draws one `docs-decision-card` per open decision (data-docs-decision="<D id>"), the first
//   unanswered one aria-current="true"; each option a `docs-decision-option` (data-docs-decision, data-docs-option =
//   its index), the recommended one data-recommended="true" with "Recommended" / "Recomendado"; a
//   `docs-decision-other` ("Other" / "Outro") on each card; one `docs-decisions-accept-all` control;
// - a click on an option (wired by its data-* attributes, inside #docs-section-pane / #docs-editor) answers it and the
//   focus (aria-current) moves to the next unanswered decision;
// - the next-step bar's `docs-next-step` (the primary button) reads "Record N decisions" / "Gravar N decisões" while
//   the document has open decisions at the edit gate; disabled with a non-empty title and a
//   `docs-next-step-status` reason while a decision has no answer (or an "Other" without text);
// - its click sends every answer in ONE writer turn (one api.requestEdit(runId, gateId, text, images, decisions) call
//   holding every decision and its choice) and ONE api.applyDocRequest whose request text (5th argument) starts with
//   "Record the chosen option for " (the change enters reviewed, #326: it counts in no remaining).
//
// #374 (frame C2) changes the contract above:
// - the section list (#docs-section-list, in the editor) has one `docs-decision-row` per open decision
//   (data-docs-decision="<id>", "D1 · to decide" / "D1 · a decidir"); a click on it makes that decision the card; the
//   decisions already recorded (**Chosen:**) are counted in one collapsed `docs-decisions-decided` group
//   ("Decided · N" / "Decididas · N"; collapsed: aria-expanded="false" on it or in it, or a <details> without open);
// - ONE `docs-decision-card` at a time (the focused one); a `docs-decision-next` control (data-docs-decision-next)
//   leads to the following decision;
// - #384: the card's footer has ONE filled button, on the right: "Next: D2" (the next open decision),
//   off with "Choose an option" / "Write your answer" ("Other" without text) until the shown decision is answered; on
//   the last open decision "Record N decisions"; no "Accept the recommendation" on the card (an option's click answers);
// - once one decision or more is answered, a `docs-decisions-record` button reads "Record N decisions" with N the
//   answered ones ("Record 1 decision" / "Gravar 1 decisão"); its click records that PARTIAL set in one writer turn
//   (requestEdit's 5th argument holds only the answered decisions), the rest stays open;
// - while the writer works the editor reads "Recording… · usually takes ~1 min" / "Gravando… · costuma levar ~1 min"
//   (the next step or its status), then "N decision(s) recorded in a single pass" / "N decisão(ões) gravada(s) numa
//   única passada".
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp, text } = require('@craftorio/ui-kit/test/renderer-app-harness');

const ITEM = 'write-doc';
const SPEC_MD = [
  '# Write doc', //                                                                  1
  '', //                                                                             2
  '## Requirements', //                                                              3
  '', //                                                                             4
  '**R1. Documents screen.** The list of the work items and their documents.', //    5
  '', //                                                                             6
  '## Open questions', //                                                            7
  '', //                                                                             8
  '**D1. Offline list?** Should the list work offline? **Recommended:** yes.', //    9
  '', //                                                                            10
  '**D2. Where the export lives**', //                                              11
  '- **Recommended:** a button on the list.', //                                    12
  '- Alternatives:', //                                                             13
  '  - A menu entry.', //                                                           14
  '  - A separate screen.', //                                                      15
  '', //                                                                            16
].join('\n');
const SPEC_PT = [
  '# Escrever doc', '', '## Requisitos', '',
  '**R1. Tela de documentos.** A lista dos itens de trabalho e seus documentos.', '',
  '## Decisões em aberto', '',
  '**D1. Lista offline?** A lista deve funcionar offline? **Recomendado:** sim.', '',
  '**D2. Onde fica a exportação**', '- **Recomendado:** um botão na lista.', '- Alternativas:', '  - Um item de menu.', '  - Uma tela separada.', '',
].join('\n');
const RECORDED = SPEC_MD.replace('Should the list work offline? **Recommended:** yes.', '**Chosen:** yes.');
const EDIT_GATE = { type: 'approval.requested', approval_id: 'a3', step_id: 'edit', edit: { agent: 'writer' } };
const WRITER_TURN = { output: { source_text: '**D1. Offline list?** **Chosen:** yes.\n\n**D2. Where the export lives**\n- **Chosen:** a button on the list.', translation_text: '**D1. Lista offline?** **Escolhido:** sim.\n\n**D2. Onde fica a exportação**\n- **Escolhido:** um botão na lista.', reply: 'Recorded.' } };

// run: false → a draft no write-doc run is writing (no gate followed); api: overrides of the fake window.api
// documents: the Documents language preference (#332); md: the source the draft starts from (#374)
async function withDecisions({ lang = 'en', run = true, api = {}, documents, md = SPEC_MD } = {}) {
  const state = { changes: [], md };
  const app = loadApp({
    storage: { 'craftorio.currentProject': 'p1' },
    api: {
      listProjects: async () => [{ id: 'p1', name: 'Project One', repo: 'https://github.com/o/r', folder: 'C:/repo' }],
      getSettings: async () => ({ lastProject: 'p1', ...(documents ? { language: { documents } } : {}) }), // #332 the document language
      listDocItems: async () => [{ item: ITEM, stage: 'design', ...(run ? { runId: 'r1', runDoc: 'spec' } : {}), docs: [
        { doc: 'intent', file: `docs/work/${ITEM}/intent.md`, status: 'accepted', translation: 'intent.pt-BR.md' },
        { doc: 'spec', file: `docs/work/${ITEM}/spec.md`, status: 'draft', translation: 'spec.pt-BR.md' },
      ] }],
      listActiveRuns: async () => (run ? [{ runId: 'r1', gates: [{ approval_id: 'a3', step_id: 'edit', edit: { agent: 'writer' } }] }] : []),
      readDoc: async () => ({ item: ITEM, doc: 'spec', status: 'draft', source: { file: `docs/work/${ITEM}/spec.md`, markdown: state.md }, translation: { file: `docs/work/${ITEM}/spec.pt-BR.md`, markdown: SPEC_PT } }),
      listDocChanges: async () => ({ changes: state.changes, unreviewed: state.changes.map((c) => c.commit), base: 'abc123' }),
      readDocAt: async (project, item, doc, commit) => ({ item, doc, commit, file: `docs/work/${ITEM}/spec.md`, before: SPEC_MD, after: RECORDED }),
      requestEdit: async () => WRITER_TURN,
      applyDocRequest: async (projectId, item, doc, messageId, request) => {
        state.changes = [...state.changes, { commit: 'c9dec00327', messageId, subject: String(request || ''), files: [`docs/work/${ITEM}/spec.md`], undone: false }];
        state.md = RECORDED; // the writer recorded D1 (the partial record of #374 answers only D1)
        return { commit: 'c9dec00327', problems: [] };
      },
      markDocReviewed: async (runId, commit) => [commit],
      resolveApproval: async () => ({}),
      ...api,
    },
  });
  await app.boot();
  if (lang !== 'en') app.sandbox.I18n.setLanguage(lang);
  app.run("showView('docs')");
  await app.settle(10);
  await app.click('#docs-list', { dataset: { item: ITEM, docsOpen: 'spec', ...(run ? { run: 'r1' } : {}) } });
  await app.settle(10);
  if (run) {
    await app.run(`DocsActions.follow('r1', ${JSON.stringify([EDIT_GATE])})`);
    await app.settle(10);
  }
  await chooseSection(app, lang === 'en' ? 'open-questions' : 'decisoes-em-aberto');
  return app;
}

// ---- reading the page (as renderer-docs-changes-326.test.js) ------------------------------------------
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
const cards = (app) => byTestid(app, 'docs-decision-card').map((html) => ({ id: attrsOf(html)['data-docs-decision'], current: attrsOf(html)['aria-current'] === 'true', text: text(html) }));
const current = (app) => cards(app).filter((c) => c.current).map((c) => c.id);
const nextStep = (app) => {
  const live = app.el('#docs-next-step');
  const drawn = fragment(fragment(editorHtml(app), 'data-testid="docs-next-step-bar"'), 'data-testid="docs-next-step"');
  const a = attrsOf(drawn);
  return {
    text: String(live.textContent || '').trim() || text(drawn),
    disabled: live.disabled === true || 'disabled' in a,
    title: String(live.title || live.getAttribute?.('title') || a.title || '').trim(),
    primary: String(live.className || a.class || '').split(/\s+/).includes('primary'),
    html: drawn,
  };
};
const liveText = (app, id) => String(app.el(`#${id}`).textContent || '').trim() || text(fragment(editorHtml(app), `data-testid="${id}"`));
const remaining = (app) => {
  const bar = fragment(editorHtml(app), 'data-testid="docs-next-step-bar"');
  return text(fragment(bar, 'data-testid="docs-changes-remaining"')) || String(app.el('#docs-changes-remaining').textContent || '').trim();
};
const count = (s) => (s === '' ? 0 : Number((/\d+/.exec(s) || ['NaN'])[0]));

// ---- driving the page -----------------------------------------------------------------------------------
let clicks = 0;
// a click on the drawn element `html`: a fresh element carrying every data-* attribute it has
async function pressHtml(app, html, within) {
  assert.notEqual(html, '', 'nothing drawn to click');
  const attrs = Object.fromEntries(Object.entries(attrsOf(html)).filter(([k]) => k.startsWith('data-')));
  const dataset = Object.fromEntries(Object.entries(attrs).map(([k, v]) => [k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase()), v]));
  clicks += 1;
  await app.click(`#t-press-${clicks}`, { dataset, attrs, within });
  await app.settle(10);
}
const PANE = ['#docs-section-pane', '#docs-editor'];
const option = (app, id, index) => byTestid(app, 'docs-decision-option').find((h) => attrsOf(h)['data-docs-decision'] === id && attrsOf(h)['data-docs-option'] === String(index)) || '';
async function chooseSection(app, id) {
  clicks += 1;
  await app.click(`#t-section-${clicks}`, { dataset: { docsSection: id, testid: 'docs-section-item' }, attrs: { 'data-docs-section': id, 'data-testid': 'docs-section-item' }, within: ['#docs-section-list', '#docs-editor'] });
  await app.settle(10);
}
const acceptAll = (app) => pressHtml(app, byTestid(app, 'docs-decisions-accept-all')[0] || '', PANE);
// #384: the decisions' one filled step lives in the card's footer, on the right ("Next: D2",
// "Record N decisions" on the last open one); the bar keeps the document's next step, off until they are recorded
const cardStep = (app) => {
  const html = elementsWith(fragment(editorHtml(app), 'class="docs-decisions-foot"'), 'class="btn sm primary')[0] || '';
  return { text: text(html), disabled: 'disabled' in attrsOf(html), html };
};
const record = (app) => pressHtml(app, cardStep(app).html, PANE);
// D1 answered with its recommended option (its first)
const acceptD1 = (app) => pressHtml(app, option(app, 'D1', 0), PANE);

// #374 helpers: the section list's decision rows, the decided group, the record button, every text the editor shows
const rows = (app) => byTestid(app, 'docs-decision-row').map((html) => ({ id: attrsOf(html)['data-docs-decision'], text: text(html), html }));
const decided = (app) => fragment(editorHtml(app), 'data-testid="docs-decisions-decided"');
const collapsed = (html) => /aria-expanded="false"/.test(html) || (/^<details\b/.test(html) && !/^<details\b[^>]*\sopen\b/.test(html));
const recordButton = (app) => byTestid(app, 'docs-decisions-record')[0] || '';
const allText = (app) => [text(editorHtml(app)), ...editorElements(app).map((e) => String(e.textContent || ''))].join(' ').replace(/\s+/g, ' ');
const EDITOR = ['#docs-section-list', '#docs-section-pane', '#docs-next-step-bar', '#docs-editor'];
// the card's "next" to decision `id` (#374 an answered decision has no row: "next" goes around every decision)
async function pressNext(app, id) {
  const next = byTestid(app, 'docs-decision-next')[0] || '';
  assert.equal(attrsOf(next)['data-docs-decision-next'], id, next);
  await pressHtml(app, next, PANE);
}

// ---- the cards ------------------------------------------------------------------------------------------
test('#374 one card at a time: the first open decision, with its options, the recommended one marked, "Other" on it', async () => {
  const app = await withDecisions();
  assert.deepEqual(cards(app).map((c) => c.id), ['D1']);
  assert.deepEqual(current(app), ['D1']);
  const options = byTestid(app, 'docs-decision-option').map(attrsOf);
  assert.deepEqual(options.map((a) => `${a['data-docs-decision']}:${a['data-docs-option']}`), ['D1:0']);
  assert.deepEqual(options.filter((a) => a['data-recommended'] === 'true').map((a) => a['data-docs-decision']), ['D1']);
  assert.equal(text(option(app, 'D1', 0)).includes('Recommended'), true, text(option(app, 'D1', 0)));
  assert.deepEqual(byTestid(app, 'docs-decision-other').map((h) => [attrsOf(h)['data-docs-decision'], text(h)]), [['D1', 'Other']]);
  assert.equal(byTestid(app, 'docs-decisions-accept-all').length, 1);
});

test('#327 in pt-BR: "Recomendado", "Outro", "Gravar N decisões"', async () => {
  const app = await withDecisions({ lang: 'pt-BR' });
  assert.equal(text(option(app, 'D1', 0)).includes('Recomendado'), true, text(option(app, 'D1', 0)));
  assert.deepEqual(byTestid(app, 'docs-decision-other').map((h) => text(h)), ['Outro']);
  await acceptAll(app);
  assert.equal(cardStep(app).text, 'Gravar 2 decisões');
});

test('#327 answering a decision moves the focus to the next unanswered one; "next" brings the answer back', async () => {
  const app = await withDecisions();
  await pressHtml(app, option(app, 'D1', 0), PANE);
  assert.deepEqual(cards(app).map((c) => c.id), ['D2']);
  assert.deepEqual(current(app), ['D2']);
  // #374 an answered decision leaves the "to decide" rows for the "Decided · N" group
  assert.deepEqual(rows(app).map((r) => r.id), ['D2']);
  assert.equal(text(decided(app)).includes('Decided · 1'), true, text(decided(app)) || 'no decided group');
  // the last open decision: the card's filled step records the answered one
  assert.deepEqual([cardStep(app).text, cardStep(app).disabled], ['Record 1 decision', false]);
});

test('#374 "Next: D2" is the card\'s one filled step, off with a hint until the shown decision is answered', async () => {
  const app = await withDecisions();
  const next = byTestid(app, 'docs-decision-next');
  assert.equal(next.length, 1, 'more than one "next" on the card');
  assert.equal(attrsOf(next[0])['data-docs-decision-next'], 'D2', next[0]);
  assert.deepEqual([cardStep(app).text, cardStep(app).disabled, attrsOf(cardStep(app).html).title], ['Next: D2', true, 'Choose an option']);
  await pressHtml(app, byTestid(app, 'docs-decision-other')[0] || '', PANE);
  assert.deepEqual([cardStep(app).text, cardStep(app).disabled, attrsOf(cardStep(app).html).title], ['Next: D2', true, 'Write your answer']);
  assert.equal(byTestid(app, 'docs-decision-accept-recommendation').length, 0, 'an "Accept the recommendation" on the card');
});

// ---- the section list (#374) --------------------------------------------------------------------------------
test('#374 the section list has one "D1 · to decide" row per open decision; a row makes its decision the card', async () => {
  const app = await withDecisions();
  assert.deepEqual(rows(app).map((r) => r.id), ['D1', 'D2']);
  assert.deepEqual(rows(app).map((r) => /\bD\d · to decide\b/.test(r.text)), [true, true], JSON.stringify(rows(app).map((r) => r.text)));
  assert.equal(rows(app)[1].text.includes('D2 · to decide'), true, rows(app)[1].text);
  await pressHtml(app, rows(app)[1].html, EDITOR);
  assert.deepEqual(current(app), ['D2']);
  assert.deepEqual(cards(app).map((c) => c.id), ['D2']);
});

test('#374 in pt-BR the rows read "D1 · a decidir"; a recorded decision is counted in a collapsed "Decididas · 1"', async () => {
  const app = await withDecisions({ lang: 'pt-BR', md: RECORDED });
  assert.deepEqual(rows(app).map((r) => r.id), ['D2']);
  assert.equal(rows(app)[0].text.includes('D2 · a decidir'), true, rows(app)[0].text);
  const group = decided(app);
  assert.equal(text(group).includes('Decididas · 1'), true, text(group) || 'no decided group');
  assert.equal(collapsed(group), true, openTag(group));
});

test('#374 the "Decided · N" group counts the recorded decisions (en)', async () => {
  const app = await withDecisions({ md: RECORDED });
  assert.equal(text(decided(app)).includes('Decided · 1'), true, text(decided(app)) || 'no decided group');
  assert.deepEqual(cards(app).map((c) => c.id), ['D2']);
});

// ---- the next step ----------------------------------------------------------------------------------------
test('#374 an unanswered decision: the card\'s filled step is "Next: D2", off; the bar\'s main button is "Apply the 2 recommended"', async () => {
  const app = await withDecisions();
  assert.deepEqual([cardStep(app).text, cardStep(app).disabled], ['Next: D2', true]);
  const step = nextStep(app);
  assert.deepEqual([step.text, step.disabled, step.primary], ['Apply the 2 recommended', false, true]); // #566: no disabled approve while decisions with a recommended option are left
  assert.equal(liveText(app, 'docs-next-step-status'), '2 left'); // #566: the status says what is left
  assert.equal(recordButton(app), '', 'a record button with nothing answered');
});

test('#374 an option\'s click answers the shown decision and moves on; "Record 1 decision" is the last one\'s filled step', async () => {
  const app = await withDecisions();
  await acceptD1(app);
  assert.equal(app.callsTo('requestEdit').length, 0, 'answering sent something to the writer');
  assert.deepEqual(cards(app).map((c) => c.id), ['D2']);
  assert.deepEqual([cardStep(app).text, cardStep(app).disabled], ['Record 1 decision', false]);
  assert.equal(liveText(app, 'docs-next-step-status'), '1 left'); // #566: D2 is left, the bar applies it ("Apply the 1 recommended")
  assert.equal(text(recordButton(app)), 'Record 1 decision');
});

test('#374 from D2\'s row: "Next: D1" off until D2 is answered; then D1 last, "Record 1 decision", "Record 2 decisions"', async () => {
  const app = await withDecisions();
  await pressHtml(app, rows(app).find((r) => r.id === 'D2')?.html || '', EDITOR);
  assert.deepEqual(cards(app).map((c) => c.id), ['D2']);
  assert.deepEqual([cardStep(app).text, cardStep(app).disabled], ['Next: D1', true]);
  await pressHtml(app, option(app, 'D2', 1), PANE);
  assert.deepEqual(cards(app).map((c) => c.id), ['D1']);
  assert.deepEqual([cardStep(app).text, cardStep(app).disabled], ['Record 1 decision', false]);
  await acceptD1(app);
  assert.equal(cardStep(app).text, 'Record 2 decisions');
  assert.deepEqual([nextStep(app).text, nextStep(app).disabled], ['Approve the spec and write the plan', true]); // #566: the approve's new label
  assert.equal(app.callsTo('requestEdit').length, 0, 'answering sent something to the writer');
});

test('#374 with the Markdown source on, the bar keeps the document\'s next step', async () => {
  const app = await withDecisions();
  await acceptD1(app); // D1 accepted: an answer waits to be recorded
  clicks += 1;
  await app.click(`#t-source-${clicks}`, { dataset: { docsToc: 'source' }, attrs: { 'data-docs-toc': 'source' }, within: ['#docs-section-list', '#docs-editor'] });
  await app.settle(10);
  assert.deepEqual(cards(app).map((c) => c.id), [], 'cards drawn over the Markdown source');
  assert.deepEqual([nextStep(app).text, nextStep(app).disabled], ['Apply the 1 recommended', false]); // #566: D2 is left, the bar applies it
  assert.equal(liveText(app, 'docs-next-step-status'), '1 left'); // #566: the status says what is left
});

for (const tab of ['preview', 'diff']) {
  test(`#374 a decision's row clicked on the "${tab}" tab shows its card on the edit tab`, async () => {
    const app = await withDecisions();
    clicks += 1;
    await app.click(`#t-tab-${clicks}`, { dataset: { docsTab: tab }, attrs: { 'data-docs-tab': tab }, within: ['#docs-editor'] });
    await app.settle(10);
    assert.deepEqual(cards(app).map((c) => c.id), [], `a card drawn on the ${tab} tab`);
    await pressHtml(app, rows(app).find((r) => r.id === 'D2')?.html || '', EDITOR);
    assert.deepEqual(cards(app).map((c) => c.id), ['D2']);
    const selected = [...editorHtml(app).matchAll(/<button\b[^>]*role="tab"[^>]*>/g)].map((m) => attrsOf(m[0])).filter((a) => a['aria-selected'] === 'true').map((a) => a['data-docs-tab']);
    assert.deepEqual([...new Set(selected)], ['edit']);
  });
}

test('#374 in pt-BR: "Próxima: D2" off with "Escolha uma opção" in the card, "Aplicar as 2 recomendadas" on, then "Gravar 1 decisão"', async () => {
  const app = await withDecisions({ lang: 'pt-BR' });
  assert.deepEqual([cardStep(app).text, cardStep(app).disabled, attrsOf(cardStep(app).html).title], ['Próxima: D2', true, 'Escolha uma opção']);
  assert.deepEqual([nextStep(app).text, nextStep(app).disabled], ['Aplicar as 2 recomendadas', false]); // #566: apply the recommended, on
  assert.equal(liveText(app, 'docs-next-step-status'), 'Faltam 2'); // #566: the status says what is left
  await acceptD1(app);
  assert.equal(text(recordButton(app)), 'Gravar 1 decisão');
});

test('#374 a partial set is recorded in ONE writer turn with only the answered decision; the rest stays open', async () => {
  const app = await withDecisions();
  await acceptD1(app); // accept D1's recommendation
  await pressHtml(app, recordButton(app), EDITOR);
  const turns = app.callsTo('requestEdit');
  assert.equal(turns.length, 1, `writer turns: ${turns.length}`);
  const sent = JSON.stringify(turns[0][4] ?? null);
  assert.equal(sent.includes('D1'), true, sent);
  assert.equal(sent.includes('D2'), false, `an unanswered decision was sent: ${sent}`);
  assert.equal(app.callsTo('applyDocRequest').length, 1);
  assert.deepEqual(rows(app).map((r) => r.id), ['D2']);
  assert.deepEqual(cards(app).map((c) => c.id), ['D2']);
  assert.equal(text(decided(app)).includes('Decided · 1'), true, text(decided(app)) || 'no decided group');
});

// ---- the recording states (#374) --------------------------------------------------------------------------
async function recordingTexts(lang) {
  let release;
  const writing = new Promise((resolve) => { release = resolve; });
  const app = await withDecisions({ lang, api: { requestEdit: async () => { await writing; return WRITER_TURN; } } });
  await acceptD1(app); // accept D1's recommendation
  const pending = pressHtml(app, recordButton(app), EDITOR);
  await app.settle(10);
  const during = allText(app);
  release();
  await pending;
  await app.settle(10);
  return { during, after: allText(app) };
}

test('#374 while the writer records: "Recording… · usually takes ~1 min", then "1 decision recorded in a single pass"', async () => {
  const { during, after } = await recordingTexts('en');
  assert.match(during, /Recording(…|\.\.\.).{0,40}· usually takes ~1 min/, during.slice(0, 600));
  assert.match(after, /1 decision recorded in a single pass/, after.slice(0, 600));
});

test('#374 in pt-BR: "Gravando… · costuma levar ~1 min", then "1 decisão gravada numa única passada"', async () => {
  const { during, after } = await recordingTexts('pt-BR');
  assert.match(during, /Gravando(…|\.\.\.).{0,40}· costuma levar ~1 min/, during.slice(0, 600));
  assert.match(after, /1 decisão gravada numa única passada/, after.slice(0, 600));
});

test('#374 an answer given while the writer records stays answered afterwards and counts in "Record 1 decision"', async () => {
  let release;
  const writing = new Promise((resolve) => { release = resolve; });
  const app = await withDecisions({ api: { requestEdit: async () => { await writing; return WRITER_TURN; } } });
  await acceptD1(app); // accept D1's recommendation: D2's card
  const pending = pressHtml(app, recordButton(app), EDITOR);
  await app.settle(10);
  await pressHtml(app, option(app, 'D2', 1), PANE); // D2 answered while D1 is being recorded
  release();
  await pending;
  await app.settle(10);
  const sent = JSON.stringify(app.callsTo('requestEdit')[0]?.[4] ?? null);
  assert.equal(sent.includes('D2'), false, `D2 went in the pass started before its answer: ${sent}`);
  // #374 D1 recorded and D2 answered: no row left to decide, both in "Decided · 2"
  assert.deepEqual(rows(app).map((r) => r.id), []);
  assert.equal(text(decided(app)).includes('Decided · 2'), true, text(decided(app)) || 'no decided group');
  assert.equal(attrsOf(option(app, 'D2', 1))['aria-pressed'], 'true', 'the answer given while recording was lost');
  assert.equal(text(recordButton(app)), 'Record 1 decision');
});

test('#374 the record button is off, with a reason, while the writer starts for the answers (no run yet)', async () => {
  let fail;
  const starting = new Promise((resolve, reject) => { fail = reject; });
  const app = await withDecisions({ run: false, api: { startRun: () => starting } });
  await acceptD1(app); // D1 accepted
  const pressed = pressHtml(app, recordButton(app), EDITOR);
  await app.settle(10);
  const a = attrsOf(recordButton(app));
  fail(new Error('the run could not start'));
  await pressed;
  await app.settle(10);
  assert.equal(app.callsTo('startRun').length, 1, 'Record did not start the writer');
  assert.deepEqual(['disabled' in a, (a.title || '').trim() !== ''], [true, true], JSON.stringify(a));
});

test('#374 the record button is off, with a reason, while a chat request to the writer runs', async () => {
  let release;
  const busy = new Promise((resolve) => { release = resolve; });
  const app = await withDecisions({ api: { requestEdit: async () => { await busy; return WRITER_TURN; } } });
  await acceptD1(app); // D1 accepted: the record button is drawn
  assert.equal('disabled' in attrsOf(recordButton(app)), false, 'the record button is off before any request');
  // a passage of the document selected, then a request sent from the writer's chat (renderer-docs-sections-325.test.js)
  const head = { nodeType: 1, tagName: 'H2', textContent: 'Requirements', previousElementSibling: null };
  const passage = 'The list of the work items and their documents.';
  const block = { nodeType: 1, tagName: 'P', dataset: { src: '5' }, textContent: passage, previousElementSibling: head };
  block.closest = (sel) => (String(sel).includes('data-src') ? block : null);
  const selection = { isCollapsed: false, rangeCount: 1, toString: () => passage, getRangeAt: () => ({ startContainer: block }), removeAllRanges() {} };
  const listeners = {};
  const reader = app.el('#docs-reader');
  reader.contentDocument = { addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); }, removeEventListener() {}, getSelection: () => selection };
  for (const fn of reader.listeners.load || []) await fn({ type: 'load', target: reader });
  for (const fn of listeners.mouseup || []) await fn({ type: 'mouseup' });
  await app.settle(10);
  const input = app.el('[data-testid="agent-chat-input"]');
  for (const fn of [...(app.el('[data-agent-chat-form]').listeners.submit || [])].reverse()) {
    input.value = 'Shorter';
    fn({ type: 'submit', preventDefault() {} });
    await app.settle(10);
    if (app.callsTo('requestEdit').length) break;
  }
  assert.equal(app.callsTo('requestEdit').length, 1, 'the chat request did not reach the writer');
  const a = attrsOf(recordButton(app));
  release();
  await app.settle(10);
  assert.deepEqual(['disabled' in a, (a.title || '').trim() !== ''], [true, true], JSON.stringify(a));
});

test('#327 accept all recommendations answers every decision: "Record 2 decisions" is the card\'s filled step, on', async () => {
  const app = await withDecisions();
  await acceptAll(app);
  // #374 one card at a time: the card drawn has its recommended option pressed
  const pressed = byTestid(app, 'docs-decision-option').map(attrsOf).filter((a) => a['aria-pressed'] === 'true');
  assert.deepEqual(pressed.map((a) => a['data-recommended']), ['true']);
  assert.equal(text(recordButton(app)) === '' || text(recordButton(app)) === 'Record 2 decisions', true, text(recordButton(app)));
  assert.deepEqual([cardStep(app).text, cardStep(app).disabled], ['Record 2 decisions', false]);
  const step = nextStep(app);
  assert.deepEqual([step.text, step.disabled, step.title], ['Approve the spec and write the plan', true, 'Record the decisions first']); // #566: the approve's new label
});

test('#327 Record sends every answer in ONE writer turn and ONE commit, a chosen option that enters reviewed', async () => {
  const app = await withDecisions();
  await pressHtml(app, option(app, 'D1', 0), PANE);
  await pressHtml(app, option(app, 'D2', 1), PANE);
  await record(app);
  const turns = app.callsTo('requestEdit');
  assert.equal(turns.length, 1, `writer turns: ${turns.length}`);
  assert.deepEqual([turns[0][0], turns[0][1]], ['r1', 'a3']);
  const sent = JSON.stringify(Array.from(turns[0]));
  assert.deepEqual(['D1', 'yes', 'D2', 'A menu entry'].filter((w) => !sent.includes(w)), [], sent);
  const commits = app.callsTo('applyDocRequest');
  assert.equal(commits.length, 1, `commits: ${commits.length}`);
  assert.equal(String(commits[0][4]).startsWith('Record the chosen option for '), true, String(commits[0][4]));
  // the translation's lines replaced: from D1 to the end of "Decisões em aberto" (lines 9-15 of SPEC_PT, its
  // trailing blank line 16 allowed), not only D1's block
  const tr = commits[0][6];
  assert.deepEqual([tr?.lines?.start, tr?.lines?.end >= 15 && tr?.lines?.end <= 16], [9, true], JSON.stringify(tr?.lines ?? null));
  assert.equal(String(tr?.text ?? ''), WRITER_TURN.output.translation_text);
  assert.equal(count(remaining(app)), 0, `remaining "${remaining(app)}"`);
});

test('#327 a document no run is writing: "Record" whose writer fails to start is usable again, not "The writer is working"', async () => {
  const app = await withDecisions({ run: false, api: { startRun: async () => { throw new Error('the run could not start'); } } });
  await acceptAll(app);
  assert.deepEqual([cardStep(app).text, cardStep(app).disabled], ['Record 2 decisions', false]);
  await record(app);
  await app.settle(10);
  assert.equal(app.callsTo('startRun').length, 1, 'Record did not start the writer');
  assert.equal(app.callsTo('requestEdit').length, 0);
  assert.deepEqual([cardStep(app).text, cardStep(app).disabled], ['Record 2 decisions', false]);
  const step = nextStep(app);
  assert.equal(liveText(app, 'docs-next-step-status').includes('The writer is working'), false, liveText(app, 'docs-next-step-status'));
  assert.equal(step.title.includes('The writer is working'), false, step.title);
});

test('#327 a document no run is writing: a writer run that ends before its edit gate leaves "Record" usable again', async () => {
  const app = await withDecisions({ run: false, api: { startRun: async () => ({ runId: 'r9' }) } });
  await acceptAll(app);
  await record(app);
  assert.equal(app.callsTo('startRun').length, 1, 'Record did not start the writer');
  await app.run(`DocsActions.follow('r9', ${JSON.stringify([{ type: 'run.failed', run_id: 'r9' }])})`);
  await app.settle(20);
  assert.equal(app.callsTo('requestEdit').length, 0, 'answers sent with no edit gate');
  assert.deepEqual([cardStep(app).text, cardStep(app).disabled], ['Record 2 decisions', false]);
  assert.equal(liveText(app, 'docs-next-step-status').includes('The writer is working'), false, liveText(app, 'docs-next-step-status'));
});

test('#327 read in PT, the cards show the translation\'s questions and options; Record still sends the source\'s texts', async () => {
  const app = await withDecisions({ documents: 'pt-BR' }); // #332 read in PT: the Documents language preference
  await pressHtml(app, option(app, 'D1', 0), PANE);
  // #374 one card at a time: D2's card, now current (labels capitalised: compared without case)
  const shown = byTestid(app, 'docs-decision-card').join(' ').toLowerCase();
  assert.deepEqual(['onde fica a exportação', 'um botão na lista', 'um item de menu', 'uma tela separada'].filter((w) => !shown.includes(w)), [], shown);
  assert.equal(shown.includes('a menu entry'), false, shown);
  await pressHtml(app, option(app, 'D2', 1), PANE);
  await record(app);
  const turns = app.callsTo('requestEdit');
  assert.equal(turns.length, 1, `writer turns: ${turns.length}`);
  const decisions = JSON.stringify(turns[0][4] ?? null);
  assert.deepEqual(['yes', 'A menu entry'].filter((w) => !decisions.includes(w)), [], decisions);
});
