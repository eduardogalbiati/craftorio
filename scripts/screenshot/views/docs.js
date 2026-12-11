// Screenshot seed of the Documents screen (--view docs, #647): a git repository for the demo project
// with three work items written through the Documents service (packages/engine/fronts/plan/domains/docs.js),
// so each request is its own commit:
// - write-doc: an accepted intent and a draft spec with three requests (one undone);
// - offline-mode: a draft intent, still the skeleton but for its Problem and two open decisions (#327);
// - keyboard-shortcuts-for-the-run-log-and-the-command-palette (a long name): a signed-off spec;
// - annual-report: started at the spec, its intent skipped (the dashed stage, #319).
// --mode list (default): the New item composer over the item cards (#319); idea: an idea typed in the
// composer; editor: write-doc's spec in the editor; changes: the same with
// the changes by request in view; review: the spec scored 5.5 by a simulated reviewer, its two
// notes (one important, one optional) to answer, at the edit gate (DocsActions.follow; #567); sign-off: the signed-off spec offering Create epic and
// phase issues and Start the Build; decisions: offline-mode's intent at its Open questions, the
// two in the list to answer (#327, #567).
// #328 (frames C3, C3b, C4a-f) writer: write-doc's spec with two requests queued on their passages and a third passage
// selected, the writer's drawer open; queue: the same with the queue open; moment-draft, moment-applying,
// moment-reviewing (with the drawer and its queue, as C4c), moment-merging: a followed run in that moment, past runs
// giving each moment's usual duration (DocsActions.follow's pastRuns).
// #333 interview-understanding (frame C7b): offline-mode's intent in its interview, the understanding card;
// interview-question (frame C7b): confirmed, one question answered and one skipped, the draft forming beside it;
// interview-ready (frame C7c): the draft written, "Rascunho pronto" with the answers kept.

const fs = require('fs');
const path = require('path');

const LONG = 'keyboard-shortcuts-for-the-run-log-and-the-command-palette';

// Swaps the block under a heading (the skeleton's "To be written" line) in both languages: one commit.
function fill(docs, DocModel, dir, item, doc, heading, en, pt, request) {
  const now = docs.readDoc(dir, { item, doc });
  const after = (md, i) => DocModel.blocks(md)[i + 1];
  const index = DocModel.blocks(now.source.markdown).findIndex((b) => b.heading === heading);
  const src = after(now.source.markdown, index);
  const tr = after(now.translation.markdown, index);
  return docs.applyRequest(dir, {
    item, doc, messageId: `seed-${item}-${doc}-${index}`, request,
    source: { lines: { start: src.start, end: src.end }, text: en },
    translation: { lines: { start: tr.start, end: tr.end }, text: pt },
  });
}

function demoDocs(appDir, dir) {
  const docs = require(path.join(appDir, 'packages', 'engine', 'fronts', 'plan', 'domains', 'docs'));
  const DocModel = require(path.join(appDir, 'packages', 'shared', 'doc-model'));
  const f = (...a) => fill(docs, DocModel, dir, ...a);

  docs.createDoc(dir, { item: 'write-doc', doc: 'intent', title: 'Write doc' });
  f('write-doc', 'intent', 'Problem', 'Stage documents are written by hand in an editor, far from the app that runs the work.', 'Os documentos de estágio são escritos à mão num editor, longe do app que roda o trabalho.', 'State the problem');
  docs.acceptDoc(dir, { item: 'write-doc', doc: 'intent', approver: 'maintainer' });
  docs.createDoc(dir, { item: 'write-doc', doc: 'spec', title: 'Write doc' });
  f('write-doc', 'spec', 'Requirements', '**R1. Documents screen.** The Documents screen lists the items of docs/work/ with their stage.\n\n**R2. The living document.** The document is edited by request, one commit each.', '**R1. Tela Documentos.** A tela Documentos lista os itens de docs/work/ com o estágio.\n\n**R2. O documento vivo.** O documento é editado por pedido, um commit cada.', 'List the items first');
  const wrong = f('write-doc', 'spec', 'Design', 'A separate editor window.', 'Uma janela de editor separada.', 'Describe the editor');
  docs.undoChange(dir, { commit: wrong.commit });
  f('write-doc', 'spec', 'Areas of concern', 'The translation must keep the headings in the same order as the source.', 'A tradução precisa manter os títulos na mesma ordem do original.', 'Name the translation risk');

  docs.createDoc(dir, { item: 'offline-mode', doc: 'intent', title: 'Offline mode' });
  f('offline-mode', 'intent', 'Problem', 'Without a network the app cannot start a run, even a simulated one.', 'Sem rede o app não inicia uma execução, nem simulada.', 'Say what breaks offline');
  // #327 two open decisions, the cards of --mode decisions
  f('offline-mode', 'intent', 'Open questions',
    '**D1. Where do offline runs keep their results until the network is back?** **Recommended:** In the workspace folder, synced on reconnect.\n- Alternative: In memory only, lost on restart.\n\n**D2. Which providers run offline?**\n- **Recommended:** Only the simulated provider.\n- Alternatives:\n  - Every provider with a local model.\n  - None: offline only reads.',
    '**D1. Onde as execuções offline guardam os resultados até a rede voltar?** **Recomendado:** Na pasta do workspace, sincronizada ao reconectar.\n- Alternativa: Só na memória, perdidos ao reiniciar.\n\n**D2. Quais provedores rodam offline?**\n- **Recomendado:** Só o provedor simulado.\n- Alternativas:\n  - Todo provedor com modelo local.\n  - Nenhum: offline só lê.',
    'List the open decisions');

  docs.createDoc(dir, { item: LONG, doc: 'intent', title: 'Keyboard shortcuts' });
  docs.acceptDoc(dir, { item: LONG, doc: 'intent', approver: 'maintainer' });
  docs.createDoc(dir, { item: LONG, doc: 'spec', title: 'Keyboard shortcuts' });
  f(LONG, 'spec', 'Requirements', '**R1.** Ctrl+K opens the command palette on every screen.', '**R1.** Ctrl+K abre a paleta de comandos em toda tela.', 'Start with the palette');
  docs.acceptDoc(dir, { item: LONG, doc: 'spec', approver: 'maintainer' });

  docs.createDoc(dir, { item: 'annual-report', doc: 'spec', title: 'Annual report' });
  f('annual-report', 'spec', 'Requirements', '**R1.** The whole year by category and by month.', '**R1.** O ano inteiro por categoria e por mês.', 'Start at the spec');
}

function seed({ appDir, project, projects, ws }) {
  const dir = path.join(path.dirname(ws.projects), 'repos', 'demo-app');
  fs.mkdirSync(dir, { recursive: true });
  projects.updateProject(ws.projects, project.id, { folder: dir });
  demoDocs(appDir, dir);
}

// #328 a passage of a section selected on the page, as a person would (the reader's mouseup)
async function selectIn(section, { click, js, pause }) {
  await click(`[data-testid="docs-section-item"][data-docs-section="${section}"]`);
  await pause(500);
  await js(`const d = document.querySelector('#docs-reader')?.contentDocument;
    const b = [...(d?.querySelectorAll('[data-src]') || [])].find((el) => !/^H[1-6]$/.test(el.tagName));
    if (b) { const r = d.createRange(); r.selectNodeContents(b); const s = d.getSelection(); s.removeAllRanges(); s.addRange(r); d.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); }`);
  await pause(300);
}

// #328 a request queued on a section's passage: the request typed and sent. #566: no Queue on the selection any more;
// with no run waiting at its edit gate the request waits in "Your requests" by itself (docs-requests.js)
async function queueOn(section, text, page) {
  await selectIn(section, page);
  await page.js(`const i = document.querySelector('#docs-writer-drawer [data-testid="agent-chat-input"]');
    if (i) { i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input', { bubbles: true })); }`);
  await page.click('#docs-writer-drawer [data-testid="agent-chat-send"]');
  await page.pause(300);
}

// #328 C3: two requests queued and a third passage selected (#566: the selection opens the drawer); the drawer stays open
async function writerWithQueue(page) {
  await queueOn('requirements', 'Follow the recommendation', page);
  await queueOn('design', 'A new menu in the sidebar', page);
  await selectIn('areas-of-concern', page);
}

// #328 C4: a followed run in one moment, its start `ago` seconds back; past runs give each moment's usual duration
const MOMENT_EVENTS = {
  'moment-draft': [72, '{ type: "step.started", step_id: "scope" }'],
  'moment-applying': [20, '{ type: "session.message_sent", step_id: "edit" }'],
  'moment-reviewing': [12, '{ type: "step.started", step_id: "review" }'],
  'moment-merging': [5, '{ type: "approval.resolved", step_id: "approval", choice: "accept" }'],
};
// one past run: the first draft 2 min, a request applied in 1 min, the review 30 s, the merge 15 s
const PAST_RUN = `(() => { const at = (s) => new Date(Date.parse('2026-12-01T10:00:00Z') + s * 1000).toISOString();
  return [{ type: 'step.started', step_id: 'scope', ts: at(0) }, { type: 'step.finished', step_id: 'draft', ts: at(120) },
    { type: 'session.message_sent', step_id: 'edit', ts: at(200) }, { type: 'session.message_received', step_id: 'edit', ts: at(260) },
    { type: 'step.started', step_id: 'review', ts: at(300) }, { type: 'step.finished', step_id: 'review', ts: at(330) },
    { type: 'approval.resolved', step_id: 'approval', choice: 'accept', ts: at(400) }, { type: 'action.executed', command: 'merge: local', ts: at(415) }]; })()`;
async function followMoment(mode, js) {
  const [ago, ev] = MOMENT_EVENTS[mode];
  await js(`await window.DocsActions.follow('demo-write-doc-run', [{ ...${ev}, ts: new Date(Date.now() - ${ago * 1000}).toISOString() }], { pastRuns: [${PAST_RUN}] });`);
}

// #333 (frames C7b, C7c) offline-mode's intent in its interview: the simulated writer's understanding and questions
// (mock-interview.js) and its gate; interview-question: confirmed, question 1 answered with the recommended option
// ("Responder e seguir") and question 2 skipped (the draft beside it: an answer, an open decision, the questions still
// to come); interview-ready: then the draft step replayed as written
async function interviewAt(mode, { click, js, pause }) {
  const { mockInterview } = require('../../../packages/engine/engine/mock-interview');
  const idea = 'Let the finance team export the runs as a CSV file, to read them in a spreadsheet.';
  await js(`window.DocsNewItem?.setIdea?.('offline-mode', ${JSON.stringify(idea)});
    await window.DocsActions.openDoc('offline-mode', 'intent');
    await window.DocsActions.follow('demo-write-doc-run', [
      { type: 'step.started', step_id: 'interview' },
      { type: 'step.finished', step_id: 'interview', output: ${JSON.stringify(mockInterview(1))} },
      { type: 'approval.requested', approval_id: 'i1', step_id: 'interview_answers', choices: [{ id: 'write' }, { id: 'adjust' }] },
    ]);`);
  await pause(500);
  if (mode === 'interview-question' || mode === 'interview-ready') {
    await click('[data-testid="docs-interview-confirm"]');
    await click('[data-testid="docs-interview-option"][data-recommended="true"]');
    await click('[data-testid="docs-next-step"]');
    await click('[data-testid="docs-interview-skip"]');
  }
  if (mode === 'interview-ready') { // frame C7c: the draft written after "Pronto, pode escrever" (the gate's answer replayed)
    const at = (s) => new Date(Date.now() - s * 1000).toISOString();
    await js(`await window.DocsActions.follow('demo-write-doc-run', [
      { type: 'approval.resolved', approval_id: 'i1', choice: 'write' },
      { type: 'step.started', step_id: 'draft', ts: '${at(110)}' },
      { type: 'step.finished', step_id: 'draft', ts: '${at(2)}', output: {} },
    ]);`);
  }
  await pause(500);
}

// the editor's states are opened from the page (DocsActions, views/docs/docs.js)
async function open({ args, click, js, pause }) {
  const mode = args.mode || 'list';
  await click('.nav-item[data-view="docs"]');
  await pause(800);
  // #319: the New item composer is always on top of the list; idea: an idea typed, its title suggested
  if (mode === 'list') return;
  if (mode === 'idea') {
    await js(`const box = document.querySelector('#docs-new-idea');
      if (box) box.value = 'Let the owner pause a run from the phone and resume it later from the desktop.';
      box?.dispatchEvent(new Event('input', { bubbles: true }));`);
    await pause(300);
    return;
  }
  if (['interview-understanding', 'interview-question', 'interview-ready'].includes(mode)) { await interviewAt(mode, { click, js, pause }); return; }
  if (mode === 'decisions') { // #327: offline-mode's intent at its Open questions, the decision cards
    await js('await window.DocsActions.openDoc(\'offline-mode\', \'intent\');');
    await pause(500);
    await click('[data-testid="docs-section-item"][data-docs-section="open-questions"]');
    await pause(500);
    return;
  }
  const item = mode === 'sign-off' ? LONG : 'write-doc';
  await js(`await window.DocsActions.openDoc(${JSON.stringify(item)}, 'spec');`);
  if (mode === 'writer' || mode === 'queue' || mode === 'moment-reviewing') { // #328 C3, C3b, C4c
    await pause(500);
    await writerWithQueue({ click, js, pause });
    if (mode === 'queue') await click('#docs-writer-head [data-docs-queue-toggle]');
  }
  if (MOMENT_EVENTS[mode]) await followMoment(mode, js);
  if (mode === 'changes') await js('document.querySelector(\'[data-testid="doc-changes"]\')?.scrollIntoView();');
  if (mode === 'review') {
    await js(`await window.DocsActions.follow('demo-write-doc-run', [
      { type: 'step.finished', step_id: 'review', output: { score: 5.5, summary: 'Clear requirements; the design is missing.', checks: [
        { name: 'Every requirement is testable', result: 'pass' },
        { name: 'Every decision has options and a recommendation', result: 'note' },
      ], notes: [
        { anchor: 'spec-design', severity: 'major', quote: 'To be written', text: 'The design section is still empty: say where the editor lives.' },
        { anchor: 'spec-r1', severity: 'minor', quote: 'with their stage', text: 'R1 could name the stage values.' },
      ] } },
      { type: 'approval.requested', approval_id: 'a1', step_id: 'edit', edit: { agent: 'writer' }, message: 'The reviewer scored the spec 5.5/10: clear requirements; the design is missing.', choices: [{ id: 'accept' }, { id: 'review_again' }, { id: 'stop' }] },
    ]);`);
  }
  await pause(800);
}

module.exports = {
  demoDocs, // #346 the Mockups editor's document picker lists the same items (views/mockups.js)
  modes: ['list', 'idea', 'editor', 'changes', 'review', 'sign-off', 'decisions', 'writer', 'queue', 'moment-draft', 'moment-applying', 'moment-reviewing', 'moment-merging', 'interview-understanding', 'interview-question', 'interview-ready'],
  open,
  seed,
};
