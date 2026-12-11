// #376 Plan sign-off follows design frame C5b, the whole Documents page (Plan & Design › Documents,
// fronts/plan/views/docs/docs.js with docs-signoff.js). Acceptance tests written before the code: the real page in
// the renderer harness (packages/ui-kit/test/renderer-app-harness.js) with a fake window.api, in pt-BR unless a test
// says otherwise. The module's own part is docs-signoff-376.test.js; the engine's is plan-signoff-376.test.js.
//
// The contract (read through the rendered page only):
// - 1. at the plan's approval gate (a write-doc run on the plan: its review, then approval.requested with step_id
//   'approval'), the sign-off REPLACES the document area: `[data-testid="signoff-preview"]` is drawn outside the foot's
//   `#docs-gate` (no sign-off markup there), and `#docs-editor-body` (the section list and the document) is hidden
//   (its `hidden` property true or its class `hidden`) while the sign-off shows; the preview's text holds the heading
//   "Ao aceitar, estas issues serão criadas" and the project's repository as owner/name ("eduardogalbiati/craftorio-demo"
//   for https://github.com/eduardogalbiati/craftorio-demo). Another document (no sign-off) keeps its body shown.
// - 3. one accept: at that gate exactly one button of the page reads "Aceitar o plano…" (the next step bar's); no
//   element anywhere says "Criar épico e issues das fases" or "Iniciar o Build" (en "Create epic and phase issues",
//   "Start the Build"), not at the plan's gate nor on a signed-off spec opened in the editor.
// - 8. the editor's stepper (`[data-testid="doc-stepper"]` in `#docs-editor-head`, one `[data-testid="doc-step"]` per
//   SDLC step, Intent first): for an item that skipped the intent and the spec (only plan.md written) the Intent and
//   Spec steps carry class `skipped` (not `done`) and say so in words, "pulada" (docs.legend_skipped, as the
//   documents list's track does); an item whose intent and spec were written keeps them `done`.
// Review of #376:
// - a failed accept (acceptDoc or resolveApproval rejecting after the sign-off's choices were sent) gives the preview
//   back: `signoff-preview` again, never `signoff-creating`, and the error shown;
// - (review 2) once accepted, a failed answer to the run's merge gate (merge_blocked, yes/no) is no failed accept: the
//   sign-off keeps `signoff-creating`;
// - an accepted plan with no run: #369's preview of the issues to create (opened from its card) replaces the document
//   like the gate's (`#docs-editor-body` hidden); once its issues are filed, the done state read from the record
//   (`signoff-done`, on reopen) keeps the accepted plan readable: `#docs-editor-body` shown.
// - (review 3) the plan's sign-off at the writer's `edit` gate (#366, choices with accept): with nothing left on the text
//   the preview replaces the document as at `approval`; the writer's drawer opened by Back to editing
//   (data-docs-gate="revise") or open decisions (`docs-decision-card`) keep `#docs-editor-body` shown; #566 a writer's
//   change to review no longer does: ⋯ › Compare versions shows the document with it (`doc-change`).
// - (review 4) read in the DOM (the harness does not apply docs.css, which hides the sign-off while the writer's drawer is
//   open): accepted at the edit gate with the drawer open, `signoff-creating` is drawn and `#docs-writer-drawer` is
//   hidden; the read-only original (#332, `docs-original-back` in its banner) at the plan's gate keeps
//   `#docs-editor-body` shown; #369's preview with the drawer open is never an empty area (the body shown or the drawer
//   closed).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp, text } = require('@craftorio/ui-kit/test/renderer-app-harness');

// ---- fixtures ---------------------------------------------------------------------------------------
const PLANNED = '2026-12-06-resumo-do-mes'; // intent accepted, spec signed off, plan at its approval gate
const DIRECT = '2026-12-06-direto-ao-plano'; // only plan.md: the intent and the spec were skipped
const SIGNED = '2026-12-06-exportar-csv'; // a signed-off spec, no plan yet
const TO_CREATE = '2026-12-06-modo-offline'; // #369 an accepted plan with no run and no issue yet (its card's sign-off)
const FILED = '2026-12-06-arquivar-runs'; // an accepted plan whose sign-off filed its issues (the record's done state)
const doc = (item, d, status) => ({ doc: d, file: `docs/work/${item}/${d}.md`, status, translation: null });
const ITEMS = [
  { item: PLANNED, stage: 'plan', title: 'Resumo do mês', docs: [doc(PLANNED, 'intent', 'accepted'), doc(PLANNED, 'spec', 'signed off'), doc(PLANNED, 'plan', 'draft')] },
  { item: DIRECT, stage: 'plan', title: 'Direto ao plano', docs: [doc(DIRECT, 'plan', 'draft')] },
  { item: SIGNED, stage: 'design', title: 'Exportar CSV', docs: [doc(SIGNED, 'intent', 'accepted'), doc(SIGNED, 'spec', 'signed off')] },
  { item: TO_CREATE, stage: 'plan', title: 'Modo offline', issues: [], docs: [doc(TO_CREATE, 'intent', 'accepted'), doc(TO_CREATE, 'spec', 'signed off'), doc(TO_CREATE, 'plan', 'accepted')] },
  { item: FILED, stage: 'plan', title: 'Arquivar runs', issues: [{ number: 10 }, { number: 11 }], docs: [doc(FILED, 'intent', 'accepted'), doc(FILED, 'spec', 'signed off'), doc(FILED, 'plan', 'accepted')] },
];
const PLAN_MD = '# Plan: Resumo do mês\n\n## Order of work\n\n1. Summary calculations\n2. Screen and menu entry\n3. Docs and version\n';
const STATUS = {
  [PLANNED]: { intent: 'accepted', spec: 'signed off', plan: 'draft' }, [DIRECT]: { plan: 'draft' }, [SIGNED]: { intent: 'accepted', spec: 'signed off' },
  [TO_CREATE]: { intent: 'accepted', spec: 'signed off', plan: 'accepted' }, [FILED]: { intent: 'accepted', spec: 'signed off', plan: 'accepted' },
};
// the record of FILED's sign-off (docs:plan-signoff with no run): its issues created under epic #9, left off the roadmap
const FILED_RECORD = { runId: 'r0', live: false, result: {
  created: [{ number: 10, url: 'https://github.com/o/r/issues/10', title: 'Arquivar runs: Summary calculations' }, { number: 11, url: 'https://github.com/o/r/issues/11', title: 'Arquivar runs: Docs and version' }],
  epic: { number: 9, title: 'Arquivar runs', url: 'https://github.com/o/r/issues/9' }, stage: null } };
const readDoc = async (_p, item, d) => ({
  item, doc: d, status: STATUS[item]?.[d] || 'draft',
  source: { file: `docs/work/${item}/${d}.md`, markdown: d === 'plan' ? PLAN_MD : `# ${d}\n\n## Problem\n\nText.\n` },
  translation: null,
});
const REVIEW = { type: 'step.finished', step_id: 'review', output: { score: 9.7, summary: 'ok', checks: [], notes: [] } };
const APPROVAL = { type: 'approval.requested', approval_id: 'a4', step_id: 'approval', message: 'The reviewer scored the plan.', choices: ['accept', 'revise', 'stop'] };

async function documents(lang = 'pt-BR', over = {}) {
  const app = loadApp({
    storage: { 'craftorio.currentProject': 'p1' },
    api: {
      listProjects: async () => [{ id: 'p1', name: 'Demo', repo: 'https://github.com/eduardogalbiati/craftorio-demo', folder: 'C:/repo' }],
      getSettings: async () => ({ lastProject: 'p1', developerMode: true }),
      listDocItems: async () => ITEMS.map((it) => ({ ...it })),
      listDocIntents: async () => [],
      readDoc,
      listDocChanges: async () => ({ changes: [], unreviewed: [], base: 'abc123' }),
      listActiveRuns: async () => [],
      getBacklog: async () => ({ epics: [] }),
      getRoadmap: async () => ({ state: 'planned', stages: [] }),
      planSignoff: async () => null,
      choosePlanSignoff: async () => ({}),
      resolveApproval: async () => ({}),
      acceptDoc: async () => ({}),
      ...over,
    },
  });
  await app.boot();
  app.sandbox.I18n.setLanguage(lang);
  app.run("showView('docs')");
  await app.settle(20);
  return app;
}

async function open(app, item, d, events = null) {
  await app.run(`DocsActions.openDoc('${item}', '${d}')`);
  await app.settle(20);
  if (events) {
    await app.run(`DocsActions.follow('r1', ${JSON.stringify(events)})`);
    await app.settle(20);
  }
}
const atPlanGate = async (lang) => { const app = await documents(lang); await open(app, PLANNED, 'plan', [REVIEW, APPROVAL]); return app; };

// ---- reading the page (as renderer-docs-card-opens-369.test.js) --------------------------------------
function elementsWith(html, mark) {
  const out = [];
  let from = 0;
  for (;;) {
    const at = html.indexOf(mark, from);
    if (at < 0) return out;
    const start = html.lastIndexOf('<', at);
    const tag = /^<([a-zA-Z][\w-]*)/.exec(html.slice(start))?.[1];
    if (!tag) { from = at + mark.length; continue; }
    const re = new RegExp(`<(/?)${tag}(?=[\\s>/])[^>]*>`, 'g');
    re.lastIndex = start;
    let depth = 0;
    let end = html.length;
    for (let m = re.exec(html); m; m = re.exec(html)) {
      if (m[1]) depth -= 1;
      else if (!m[0].endsWith('/>') && !/^<(input|img|br|hr)\b/i.test(m[0])) depth += 1;
      if (depth === 0) { end = m.index + m[0].length; break; }
    }
    out.push(html.slice(start, end));
    from = html.indexOf('>', at) + 1;
  }
}
const fragment = (html, mark) => elementsWith(html, mark)[0] || '';
const pageHtml = (app) => [...app.elements.values(), ...app.created].map((e) => String(e.innerHTML || '')).join('\n');
const isHidden = (el) => el.hidden === true || el.classList.contains('hidden');
const OLD_CARDS = { 'pt-BR': ['Criar épico e issues das fases', 'Iniciar o Build'], en: ['Create epic and phase issues', 'Start the Build'] };

// ---- 1. the sign-off replaces the document area --------------------------------------------------------
test('#376 at the plan\'s gate the sign-off replaces the document: drawn outside the foot, the document body hidden', async () => {
  const app = await atPlanGate();
  const signoff = fragment(pageHtml(app), 'data-testid="signoff-preview"');
  assert.notEqual(signoff, '', 'no plan sign-off (signoff-preview) on the page');
  assert.equal(String(app.el('#docs-gate').innerHTML || '').includes('signoff-'), false, 'the sign-off is still drawn in the foot (#docs-gate), under the editor');
  assert.equal(isHidden(app.el('#docs-editor-body')), true, 'the document (#docs-editor-body) is still shown beside the sign-off');
});

test('#376 the sign-off\'s heading "Ao aceitar, estas issues serão criadas" and the repository owner/name', async () => {
  const app = await atPlanGate();
  const words = text(fragment(pageHtml(app), 'data-testid="signoff-preview"'));
  assert.equal(words.includes('Ao aprovar, estas issues serão criadas'), true, `sign-off text: ${words}`); // #566: "aceitar" became "aprovar"
  assert.equal(words.includes('eduardogalbiati/craftorio-demo'), true, `sign-off text: ${words}`);
});

test('#376 (en) the sign-off\'s heading "When you accept, these issues will be created"', async () => {
  const app = await atPlanGate('en');
  const words = text(fragment(pageHtml(app), 'data-testid="signoff-preview"'));
  assert.equal(words.includes('When you approve, these issues will be created'), true, `sign-off text: ${words}`); // #566: "accept" became "approve"
});

test('#376 a document without a sign-off keeps its body shown', async () => {
  const app = await documents();
  await open(app, SIGNED, 'spec');
  assert.equal(isHidden(app.el('#docs-editor-body')), false, 'the spec\'s body is hidden');
});

// ---- 3. one accept, no old cards ------------------------------------------------------------------------
test('#376 at the plan\'s gate exactly one accept and none of the old cards', async () => {
  const app = await atPlanGate();
  const html = pageHtml(app);
  const accepts = elementsWith(html, '<button').map((b) => text(b).trim()).filter((l) => /^Aprovar o plano/.test(l)); // #566: "Aceitar o plano…" became "Aprovar o plano…"
  assert.equal(accepts.length, 1, `accept buttons: ${accepts.join(' | ')}`);
  for (const old of OLD_CARDS['pt-BR']) assert.equal(text(html).includes(old), false, `the page still shows "${old}"`);
});

test('#376 a signed-off spec opened in the editor shows no "Criar épico e issues das fases" nor "Iniciar o Build"', async () => {
  const app = await documents();
  await open(app, SIGNED, 'spec');
  const words = text(String(app.el('#docs-gate').innerHTML || ''));
  for (const old of OLD_CARDS['pt-BR']) assert.equal(words.includes(old), false, `the gate card still shows "${old}": ${words}`);
});

test('#376 (en) a signed-off spec shows no "Create epic and phase issues" nor "Start the Build"', async () => {
  const app = await documents('en');
  await open(app, SIGNED, 'spec');
  const words = text(String(app.el('#docs-gate').innerHTML || ''));
  for (const old of OLD_CARDS.en) assert.equal(words.includes(old), false, `the gate card still shows "${old}": ${words}`);
});

// ---- review of #376: a failed accept, an accepted plan with no run ------------------------------------------
// clicks the next step bar's primary action (the accept at the plan's gate) as a user does
async function pressPrimary(app) {
  const next = fragment(pageHtml(app), 'data-testid="docs-next-step"');
  assert.notEqual(next, '', 'no primary action in the editor');
  const open = /^<[^>]*>/.exec(next)?.[0] || '';
  const dataset = {};
  for (const m of open.matchAll(/\sdata-([\w-]+)="([^"]*)"/g)) if (m[1] !== 'testid') dataset[m[1].replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = m[2];
  await app.click('#docs-editor', { dataset });
  await app.settle(20);
}

for (const failing of ['acceptDoc', 'resolveApproval']) {
  test(`#376 a failed accept (${failing} rejects) gives the preview back, never "Criando as issues…"`, async () => {
    const app = await documents('pt-BR', { [failing]: async () => { throw new Error('GitHub did not answer'); } });
    await open(app, PLANNED, 'plan', [REVIEW, APPROVAL]);
    await pressPrimary(app);
    const html = pageHtml(app);
    assert.equal(html.includes('data-testid="signoff-creating"'), false, `still creating after the failed accept: ${text(fragment(html, 'data-testid="signoff-creating"'))}`);
    assert.notEqual(fragment(html, 'data-testid="signoff-preview"'), '', 'the preview did not come back after the failed accept');
  });
}

// (review 2 of #376) the plan accepted, its issues on their way: the run's merge then fails and asks yes/no
// (merge_blocked); a failed answer to THAT gate is no failed accept, the sign-off keeps "Criando as issues…"
test('#376 a failed answer to the merge gate while the issues are created keeps the creating state', async () => {
  const MERGE_BLOCKED = { type: 'approval.requested', approval_id: 'a5', step_id: 'merge_blocked', message: 'The local merge failed.', choices: [] };
  const app = await documents('pt-BR', {
    planSignoff: async (_p, _item, runId) => (runId === 'r1' ? { runId: 'r1', live: true } : null),
    resolveApproval: async (id) => { if (id === 'a5') throw new Error('the engine did not answer'); return {}; },
  });
  await open(app, PLANNED, 'plan', [REVIEW, APPROVAL]);
  await pressPrimary(app);
  assert.notEqual(fragment(pageHtml(app), 'data-testid="signoff-creating"'), '', 'no creating state after the accept (precondition)');
  await app.run(`DocsActions.follow('r1', ${JSON.stringify([MERGE_BLOCKED])})`);
  await app.settle(20);
  assert.notEqual(fragment(pageHtml(app), 'data-testid="doc-gate-retry"'), '', 'no merge gate (Retry) on the page (precondition)');
  assert.notEqual(fragment(pageHtml(app), 'data-testid="signoff-creating"'), '', 'no creating state beside the merge gate (precondition)');
  await app.click('#docs-editor', { dataset: { docsGate: 'yes' } });
  await app.settle(20);
  const html = pageHtml(app);
  assert.notEqual(fragment(html, 'data-testid="signoff-creating"'), '', `the creating state was lost after the merge gate's failed answer; preview shown: ${html.includes('data-testid="signoff-preview"')}`);
});

test('#376 an accepted plan with no run (#369, opened to create its issues): its preview replaces the document too', async () => {
  const app = await documents();
  await open(app, TO_CREATE, 'plan');
  assert.notEqual(fragment(pageHtml(app), 'data-testid="signoff-preview"'), '', 'no preview of the issues to create');
  assert.equal(isHidden(app.el('#docs-editor-body')), true, 'the document is still shown beside the preview');
});

test('#376 an accepted plan whose issues were filed: the done state read from the record keeps the plan readable', async () => {
  const app = await documents('pt-BR', { planSignoff: async (_p, item) => (item === FILED ? FILED_RECORD : null) });
  await open(app, FILED, 'plan');
  assert.notEqual(fragment(pageHtml(app), 'data-testid="signoff-done"'), '', 'no done state read from the record');
  assert.equal(isHidden(app.el('#docs-editor-body')), false, 'the accepted plan (#docs-editor-body) is hidden behind the done state');
});

// ---- review 3 of #376: the plan's sign-off at the writer's edit gate (#366) ------------------------------------
// After #366 the plan comes out of the writer already reviewed and is signed off at the `edit` gate (its accept), not
// only at `approval`. The preview takes the document's place there only when nothing is left to do on the text: a
// writer's change to review (the note applied), the writer's drawer opened with Back to editing, or open decisions
// keep the document in view (never an empty area).
const EDIT = { type: 'approval.requested', approval_id: 'a3', step_id: 'edit', edit: { agent: 'writer' }, choices: ['accept', 'review_again', 'stop'] };
const PLAN_FILE = `docs/work/${PLANNED}/plan.md`;
const PLAN_MD_AFTER = PLAN_MD.replace('3. Docs and version', '3. Docs, changelog and version');
const atPlanEditGate = async (over = {}) => { const app = await documents('pt-BR', over); await open(app, PLANNED, 'plan', [REVIEW, EDIT]); return app; };

test('#376 (edit gate) nothing left on the text: the preview takes the document\'s place, as at the approval gate', async () => {
  const app = await atPlanEditGate();
  assert.notEqual(fragment(pageHtml(app), 'data-testid="signoff-preview"'), '', 'no plan sign-off (signoff-preview) at the edit gate');
  assert.equal(isHidden(app.el('#docs-editor-body')), true, 'the document (#docs-editor-body) is still shown beside the sign-off');
});

// #566 (proposal: approving marks the writer's changes as reviewed; "Compare versions" goes to the ⋯): a writer's change
// to review no longer holds the sign-off, which takes the document's place at once; the change is still seen, by the
// editor's ⋯ › Compare versions (data-docs-versions), which brings the document back on the change's card
test('#376 #566 (edit gate) the note applied, the writer\'s change to review: the sign-off shows, and ⋯ › Compare versions shows the document with the change', async () => {
  const CHANGE = { commit: 'c1aaaaaaaa', messageId: 'req-1', subject: 'Apply the review note: name the changelog.', files: [PLAN_FILE], undone: false };
  const app = await atPlanEditGate({
    listDocChanges: async () => ({ changes: [CHANGE], unreviewed: ['c1aaaaaaaa'], base: 'abc123' }),
    readDocAt: async (_p, item, d, commit) => ({ item, doc: d, commit, file: PLAN_FILE, before: PLAN_MD, after: PLAN_MD_AFTER, translation: null }),
    readDoc: async (p, item, d) => (item === PLANNED && d === 'plan' ? { ...(await readDoc(p, item, d)), source: { file: PLAN_FILE, markdown: PLAN_MD_AFTER } } : readDoc(p, item, d)),
  });
  assert.notEqual(fragment(pageHtml(app), 'data-testid="signoff-preview"'), '', 'no plan sign-off (signoff-preview) while a change waits for review');
  assert.equal(isHidden(app.el('#docs-editor-body')), true, 'the document (#docs-editor-body) is still shown beside the sign-off');
  await app.click('#docs-editor', { dataset: { docsVersions: '' } });
  await app.settle(20);
  assert.equal(isHidden(app.el('#docs-editor-body')), false, 'the document (#docs-editor-body) is hidden while Compare versions is open');
  assert.match(fragment(pageHtml(app), 'data-testid="doc-change"'), /c1aaaaaaaa/, 'Compare versions does not list the writer\'s change');
});

test('#376 (edit gate) the writer\'s drawer opened: the document is in view, never the empty area', async () => {
  const app = await atPlanEditGate();
  await app.click('#docs-editor', { dataset: { docsWriterToggle: '' } }); // #566: Back to editing (data-docs-gate="revise") left the gate bar; the drawer opens from its own button
  await app.settle(20);
  assert.equal(app.el('#docs-writer-drawer').hidden === false, true, 'the writer\'s drawer did not open (precondition)');
  assert.equal(isHidden(app.el('#docs-editor-body')), false, 'the document (#docs-editor-body) is hidden while the writer\'s drawer is open');
});

test('#376 (edit gate) open decisions and no open note: their cards stay in view with the document', async () => {
  const DECIDE = '# Plan: Resumo do mês\n\n## Open questions\n\n**D1. Export format**\n- **Recommended:** CSV.\n- Alternative: `JSON`.\n\n## Order of work\n\n1. Summary calculations\n';
  const app = await atPlanEditGate({
    readDoc: async (p, item, d) => (item === PLANNED && d === 'plan' ? { ...(await readDoc(p, item, d)), source: { file: PLAN_FILE, markdown: DECIDE } } : readDoc(p, item, d)),
  });
  assert.notEqual(fragment(pageHtml(app), 'data-testid="docs-decision-card"'), '', 'no open decision card (docs-decision-card)');
  assert.equal(isHidden(app.el('#docs-editor-body')), false, 'the document (#docs-editor-body) is hidden while decisions are open');
});

// #567 an optional note with no answer holds nothing: the issues the accept creates are in view at once, the list to
// answer (out of the document's body) beside them; an important one keeps the document in view until it is answered
for (const [where, gate] of [['approval gate', APPROVAL], ['edit gate', EDIT]]) {
  const noted = (severity) => ({ ...REVIEW, output: { ...REVIEW.output, score: 8, notes: [{ severity, text: 'Name the changelog.' }] } });
  test(`#567 (${where}) an open optional note: the issues in view with the note beside them, the accept on, the bar saying it stays as it is`, async () => {
    const app = await documents('en');
    await open(app, PLANNED, 'plan', [noted('minor'), gate]);
    assert.equal(isHidden(app.el('#docs-editor-body')), true, 'an optional note keeps the issues out of view');
    assert.equal(isHidden(app.el('#docs-notes')), false, 'the note is out of view');
    const bar = pageHtml(app);
    assert.match(fragment(bar, 'data-testid="docs-next-step"'), /data-docs-gate="accept"/);
    assert.equal(text(fragment(bar, 'data-testid="docs-next-step-status"')), '1 optional note with no answer stays as it is');
  });
  test(`#567 (${where}) an open important note: the document stays in view, "Apply the 1 recommended" the next step`, async () => {
    const app = await documents('en');
    await open(app, PLANNED, 'plan', [noted('major'), gate]);
    assert.equal(isHidden(app.el('#docs-editor-body')), false, 'the document is hidden behind the sign-off while an important note is open');
    assert.equal(text(fragment(pageHtml(app), 'data-testid="docs-next-step"')), 'Apply the 1 recommended');
  });
}

// ---- review 4 of #376: the writer's drawer and the read-only original beside the sign-off ---------------------
// The DOM harness does not apply docs.css (".docs-editor:has(.docs-writer-drawer:not([hidden])) .docs-plan-signoff"
// hides the sign-off while the drawer is open), so the contract is read in the DOM: the sign-off in view means the
// drawer closed (`#docs-writer-drawer` hidden), the document in view means `#docs-editor-body` shown.
const drawerClosed = (app) => app.el('#docs-writer-drawer').hidden === true;

test('#376 (edit gate) accepted with the writer\'s drawer open: the drawer closes and "Criando as issues…" is in view', async () => {
  const app = await atPlanEditGate({ planSignoff: async (_p, _item, runId) => (runId === 'r1' ? { runId: 'r1', live: true } : null) });
  await app.click('#docs-editor', { dataset: { docsWriterToggle: '' } }); // #566: Back to editing (data-docs-gate="revise") left the gate bar; the drawer opens from its own button
  await app.settle(20);
  assert.equal(drawerClosed(app), false, 'the writer\'s drawer did not open (precondition)');
  await app.click('#docs-editor', { dataset: { docsGate: 'accept', docsWriterToggle: undefined } }); // #566: the harness keeps the toggle's data-* on #docs-editor; cleared so the click is the accept
  await app.settle(20);
  assert.notEqual(fragment(pageHtml(app), 'data-testid="signoff-creating"'), '', 'no creating state after the accept');
  assert.equal(drawerClosed(app), true, 'the writer\'s drawer is still open over the creating state (docs.css hides the sign-off then)');
});

test('#376 the read-only original (#332) at the plan\'s gate: the document stays in view, its way back reachable', async () => {
  const PT_PLAN = '# Plano: Resumo do mês\n\n## Ordem do trabalho\n\n1. Cálculos do resumo\n2. Tela e entrada no menu\n3. Docs e versão\n';
  const app = await documents('pt-BR', {
    getSettings: async () => ({ lastProject: 'p1', developerMode: true, language: { documents: 'pt-BR' } }),
    readDoc: async (p, item, d) => ({ ...(await readDoc(p, item, d)), ...(item === PLANNED && d === 'plan' ? { translation: { file: `docs/work/${PLANNED}/plan.pt-BR.md`, markdown: PT_PLAN } } : {}) }),
  });
  await open(app, PLANNED, 'plan', [REVIEW, APPROVAL]);
  await app.click('#docs-editor', { dataset: { docsOriginal: 'view' }, within: ['#docs-section-pane', '#docs-editor'] });
  await app.settle(20);
  assert.notEqual(fragment(pageHtml(app), 'data-testid="docs-original-back"'), '', 'the original is not shown (no docs-original-back: precondition)');
  assert.equal(isHidden(app.el('#docs-editor-body')), false, 'the read-only original (#docs-editor-body) is hidden behind the sign-off: its way back is out of reach');
});

test('#376 an accepted plan with no run (#369) with the writer\'s drawer open: never the empty area', async () => {
  const app = await documents();
  await open(app, TO_CREATE, 'plan');
  assert.notEqual(fragment(pageHtml(app), 'data-testid="signoff-preview"'), '', 'no preview of the issues to create (precondition)');
  await app.click('#docs-editor', { dataset: { docsWriterToggle: '' } });
  await app.settle(20);
  const bodyShown = !isHidden(app.el('#docs-editor-body'));
  assert.equal(bodyShown || drawerClosed(app), true, 'the document is hidden and the drawer open (docs.css hides the preview then): an empty area');
});

// ---- 8. skipped documents in the stepper ------------------------------------------------------------------
function stepper(app) {
  const head = String(app.el('#docs-editor-head').innerHTML || '');
  return elementsWith(fragment(head, 'data-testid="doc-stepper"'), 'data-testid="doc-step"').map((li) => {
    const cls = (/class="([^"]*)"/.exec(li)?.[1] || '').split(/\s+/);
    return { skipped: cls.includes('skipped'), done: cls.includes('done'), text: text(li) };
  });
}

test('#376 an item that skipped the intent and the spec: the stepper shows them skipped ("pulada"), not done', async () => {
  const app = await documents();
  await open(app, DIRECT, 'plan');
  const steps = stepper(app);
  assert.ok(steps.length >= 3, `stepper steps: ${steps.length}`);
  const [intent, spec] = steps;
  assert.deepEqual({ skipped: intent.skipped, done: intent.done }, { skipped: true, done: false }, `intent step: ${intent.text}`);
  assert.deepEqual({ skipped: spec.skipped, done: spec.done }, { skipped: true, done: false }, `spec step: ${spec.text}`);
  assert.equal(intent.text.includes('pulada'), true, `intent step: ${intent.text}`);
  assert.equal(spec.text.includes('pulada'), true, `spec step: ${spec.text}`);
});

test('#376 an item whose intent and spec were written keeps them done in the stepper', async () => {
  const app = await documents();
  await open(app, PLANNED, 'plan');
  const [intent, spec] = stepper(app);
  assert.deepEqual({ skipped: intent.skipped, done: intent.done }, { skipped: false, done: true }, `intent step: ${intent.text}`);
  assert.deepEqual({ skipped: spec.skipped, done: spec.done }, { skipped: false, done: true }, `spec step: ${spec.text}`);
});
