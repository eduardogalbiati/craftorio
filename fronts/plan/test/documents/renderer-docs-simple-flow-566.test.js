// #566 the Documents screen as one simple flow (fronts/plan/views/docs/docs.js, docs-primary.js, docs-review.js,
// docs-signoff.js; proposal craftorio-docs assets/issues/documents-simple-flow/proposta.md and its mockup.html):
// - one main button per state, the same for the Intention, the Spec and the Plan: none while the writer writes or the
//   reviewer reads (the status line says what happens and about how long, "~2 min"); "Apply the N recommended" while
//   notes are to resolve (recommended = the `major` notes); "Approve the intention and write the spec" / "Approve the
//   spec and write the plan" / "Approve the plan and create N issues" when ready; "Review again" when the review failed,
//   the screen saying the draft is whole and "go on without a review" a quiet button beside it;
// - a note's answers are Apply and "Leave as it is" (no Discard);
// - the steps on top are Intention · Spec · Plan · Roadmap (Build, Shipped and Maintain leave the editor's top);
//   a click on an approved step only shows that document (nothing is written);
// - while the writer only reads the code (scope / evidence, before the interview) the screen does not say it writes.
// Acceptance tests written before the code: the real page in the renderer harness
// (packages/ui-kit/test/renderer-app-harness.js) with a fake window.api, read through the editor's markup only
// (the helpers as renderer-docs-review-329.test.js). A "main button" is a <button> of the editor whose class has
// `primary`; a "quiet" one is a button without it.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp, text } = require('@craftorio/ui-kit/test/renderer-app-harness');

const ITEM = 'write-doc';
const MD = {
  intent: '# Write doc\n\n## Problem\n\nThe documents are hard to follow.\n\n## Outcome\n\nOne flow.\n',
  spec: '# Spec: Write doc\n\n## Requirements\n\n**R1. One flow.** One main button per state.\n\n## Design\n\nThe editor.\n',
  // four steps of work: four issues
  plan: '# Plan: Write doc\n\n## Order of work\n\n1. Summary calculations\n2. Screen and menu entry\n3. Docs and version\n4. Release notes\n',
};
const STATUSES = {
  intent: { intent: 'draft' },
  spec: { intent: 'accepted', spec: 'draft' },
  plan: { intent: 'accepted', spec: 'signed off', plan: 'draft' },
};

const at = (ms) => new Date(Date.now() - ms).toISOString();
const DRAFT_STARTED = { ts: at(30000), type: 'step.started', step_id: 'draft', visit: 1 };
const DRAFT_FINISHED = { ts: at(20000), type: 'step.finished', step_id: 'draft', visit: 1 };
const REVIEW_STARTED = { ts: at(10000), type: 'step.started', step_id: 'review', visit: 1 };
const review = (notes = []) => ({ ts: at(5000), type: 'step.finished', step_id: 'review', output: { score: notes.length ? 5.5 : 9.5, summary: 'ok', checks: [], notes: notes.map((n) => ({ ...n })) } });
const EDIT_GATE = { ts: at(4000), type: 'approval.requested', approval_id: 'a3', step_id: 'edit', edit: { agent: 'writer' }, choices: [{ id: 'accept' }, { id: 'review_again' }, { id: 'stop' }] };
// the reviewer could not finish: the draft is untouched
const REVIEW_FAILED = { ts: at(4000), type: 'step.failed', step_id: 'review', error: 'reviewer timed out' };
// three important (major) notes and one optional (minor)
const NOTES = [
  { anchor: 'problem', severity: 'major', text: 'Say who is hurt.' },
  { anchor: 'problem', severity: 'major', text: 'Give one example.' },
  { anchor: 'outcome', severity: 'major', text: 'Say how it is measured.' },
  { anchor: 'outcome', severity: 'minor', text: 'Shorter title.' },
];

async function editorApp({ doc = 'intent', lang = 'en', api = {} } = {}) {
  const status = { ...STATUSES[doc] };
  const app = loadApp({
    storage: { 'craftorio.currentProject': 'p1' },
    api: {
      listProjects: async () => [{ id: 'p1', name: 'Project One', repo: 'https://github.com/o/r', folder: 'C:/repo' }],
      getSettings: async () => ({ lastProject: 'p1' }),
      listDocItems: async () => [{
        item: ITEM, stage: doc, title: 'Write doc',
        docs: Object.keys(status).map((d) => ({ doc: d, file: `docs/work/${ITEM}/${d}.md`, status: status[d], translation: null })),
      }],
      readDoc: async (_p, item, d) => ({ item, doc: d, status: status[d] || 'draft', source: { file: `docs/work/${item}/${d}.md`, markdown: MD[d] }, translation: null }),
      listDocChanges: async () => ({ changes: [], unreviewed: [], base: 'abc123' }),
      listActiveRuns: async () => [],
      getBacklog: async () => ({ epics: [] }),
      getRoadmap: async () => ({ state: 'planned', stages: [] }),
      planSignoff: async () => null,
      resolveApproval: async () => ({}),
      acceptDoc: async () => ({}),
      ...api,
    },
  });
  await app.boot();
  if (lang !== 'en') app.sandbox.I18n.setLanguage(lang);
  app.run("showView('docs')");
  await app.settle(10);
  return app;
}

async function open(app, doc, events = []) {
  await app.run(`DocsActions.openDoc('${ITEM}', '${doc}')`);
  await app.settle(10);
  if (events.length) {
    await app.run(`DocsActions.follow('r1', ${JSON.stringify(events)})`);
    await app.settle(20);
  }
}

// ---- reading the page (as renderer-docs-review-329.test.js) ------------------------------------------------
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
    const i = html.indexOf(mark, from);
    if (i < 0) return out;
    const el = elementAt(html, html.lastIndexOf('<', i));
    if (el) out.push(el);
    from = i + mark.length;
  }
}
const fragment = (html, mark) => elementsWith(html, mark)[0] || '';
function attrsOf(html) {
  const attrs = {};
  const open = html.slice(0, html.indexOf('>') + 1);
  for (const m of open.replace(/^<[\w-]+/, '').replace(/\/?>$/, '').matchAll(/([\w:-]+)(?:="([^"]*)")?/g)) attrs[m[1]] = m[2] ?? '';
  return attrs;
}
const staticMarkup = (app) => String(app.defs.get('docs')?.markup || '');
const NOT_EDITOR = /^#docs-(new|list|intents|filters|views|sort|lead|chat)/;
const editorElements = (app) => [...app.elements].filter(([k]) => /^#docs-/.test(k) && !NOT_EDITOR.test(k)).map(([, e]) => e);
const editorHtml = (app) => [fragment(staticMarkup(app), 'id="docs-editor-area"'), ...editorElements(app).map((e) => String(e.innerHTML || ''))].join('\n');

// every <button> of the editor: its text and whether it is a main (primary) one; a hidden one is not counted
function buttons(app) {
  const html = editorHtml(app);
  const out = [];
  for (const m of html.matchAll(/<button\b[^>]*>/gi)) {
    const attrs = attrsOf(m[0]);
    if ('hidden' in attrs) continue;
    out.push({ text: text(elementAt(html, m.index)).replace(/\s+/g, ' ').trim(), primary: String(attrs.class || '').split(/\s+/).includes('primary') });
  }
  return out;
}
const mainButtons = (app) => buttons(app).filter((b) => b.primary).map((b) => b.text);
const quietButtons = (app) => buttons(app).filter((b) => !b.primary).map((b) => b.text);
// what the screen says about the run: the next step bar's status line and the band under the header
const said = (app) => [
  text(fragment(editorHtml(app), 'data-testid="docs-next-step-status"')),
  app.el('#docs-run-band').hidden ? '' : text(String(app.el('#docs-run-band').innerHTML || '')),
].join(' ').replace(/\s+/g, ' ').trim();
const editorText = (app) => text(editorHtml(app)).replace(/\s+/g, ' ');
const ABOUT = /~\s?\d+\s?(s|min)\b/; // "~2 min", "~30 s"

// ---- writing and reviewing: no main button, the screen says what happens and about how long -----------------
test('#566 while the writer writes the draft there is no main button', async () => {
  const app = await editorApp();
  await open(app, 'intent', [DRAFT_STARTED]);
  assert.deepEqual(mainButtons(app), []);
});

test('#566 while the writer writes the draft the screen says it is writing and about how long it takes', async () => {
  const app = await editorApp();
  await open(app, 'intent', [DRAFT_STARTED]);
  const s = said(app);
  assert.match(s, /\bwriting\b/i, `the screen says: "${s}"`);
  assert.match(s, ABOUT, `no approximate time in: "${s}"`);
});

test('#566 while the reviewer reads there is no main button and the screen says the reviewer is reading, with about how long', async () => {
  const app = await editorApp();
  await open(app, 'intent', [DRAFT_STARTED, DRAFT_FINISHED, REVIEW_STARTED]);
  const s = said(app);
  assert.deepEqual(mainButtons(app), []);
  assert.match(s, /\breview/i, `the screen says: "${s}"`);
  assert.match(s, ABOUT, `no approximate time in: "${s}"`);
});

// ---- true states: reading the code is not writing -------------------------------------------------------
for (const step of ['scope', 'evidence']) {
  test(`#566 while the writer only reads the code (${step}) the screen does not say it is writing the draft`, async () => {
    const app = await editorApp();
    await open(app, 'intent', [{ ts: at(5000), type: 'step.started', step_id: step, visit: 1 }]);
    const s = said(app);
    assert.doesNotMatch(s, /\bwriting\b/i, `the screen says: "${s}"`);
    assert.match(s, /\bread/i, `the screen does not say the writer reads: "${s}"`);
  });
}

test('#566 in pt-BR while the writer only reads the code the screen does not say "escrevendo"', async () => {
  const app = await editorApp({ lang: 'pt-BR' });
  await open(app, 'intent', [{ ts: at(5000), type: 'step.started', step_id: 'scope', visit: 1 }]);
  const s = said(app);
  assert.doesNotMatch(s, /escrevendo/i, `a tela diz: "${s}"`);
});

// ---- notes to resolve ---------------------------------------------------------------------------------
test('#566 with notes to resolve the one main button is "Apply the 3 recommended" (the major notes)', async () => {
  const app = await editorApp();
  await open(app, 'intent', [review(NOTES), EDIT_GATE]);
  assert.deepEqual(mainButtons(app), ['Apply the 3 recommended']);
});

test('#566 in pt-BR with notes to resolve the one main button is "Aplicar as 3 recomendadas"', async () => {
  const app = await editorApp({ lang: 'pt-BR' });
  await open(app, 'intent', [review(NOTES), EDIT_GATE]);
  assert.deepEqual(mainButtons(app), ['Aplicar as 3 recomendadas']);
});

test('#566 each note answers with Apply or "Leave as it is", never Discard', async () => {
  const app = await editorApp();
  await open(app, 'intent', [review(NOTES), EDIT_GATE]);
  const quiet = quietButtons(app);
  const count = (label) => quiet.filter((b) => b === label).length;
  // a note may be drawn in more than one place: each drawn note has its pair
  assert.equal(count('Leave as it is') > 0 && count('Leave as it is') === count('Apply'), true, `the quiet buttons: ${quiet.join(' | ')}`);
  assert.equal(quiet.includes('Discard'), false, `a Discard is still drawn: ${quiet.join(' | ')}`);
});

// ---- ready to approve: one verb, saying both things it does --------------------------------------------
for (const [doc, label] of [
  ['intent', 'Approve the intention and write the spec'],
  ['spec', 'Approve the spec and write the plan'],
  ['plan', 'Approve the plan and create 4 issues'],
]) {
  test(`#566 a reviewed ${doc} with nothing to resolve has the one main button "${label}"`, async () => {
    const app = await editorApp({ doc });
    await open(app, doc, [review([]), EDIT_GATE]);
    assert.deepEqual(mainButtons(app), [label]);
  });
}

// ---- the review failed ------------------------------------------------------------------------------------
test('#566 when the review failed the one main button is "Review again", "go on without a review" a quiet one beside it', async () => {
  const app = await editorApp();
  await open(app, 'intent', [DRAFT_STARTED, DRAFT_FINISHED, REVIEW_STARTED, REVIEW_FAILED]);
  assert.deepEqual(mainButtons(app), ['Review again']);
  const quiet = quietButtons(app);
  assert.equal(quiet.some((b) => /without a review/i.test(b)), true, `the quiet buttons: ${quiet.join(' | ')}`);
});

test('#566 in pt-BR when the review failed the screen says "O rascunho está inteiro" and offers "Revisar de novo"', async () => {
  const app = await editorApp({ lang: 'pt-BR' });
  await open(app, 'intent', [DRAFT_STARTED, DRAFT_FINISHED, REVIEW_STARTED, REVIEW_FAILED]);
  assert.deepEqual(mainButtons(app), ['Revisar de novo']);
  assert.equal(editorText(app).includes('O rascunho está inteiro'), true, `a tela: "${editorText(app).slice(0, 400)}"`);
});

// ---- the steps on top -------------------------------------------------------------------------------------
// each step of the editor head: its name (the <b> when there is one, else its text), its state, whether current
const stepsOf = (app) => [...String(app.el('#docs-editor-head').innerHTML || '').matchAll(/<li\b([^>]*data-testid="doc-step"[^>]*)>([\s\S]*?)<\/li>/g)].map((m) => ({
  name: text((/<b>([\s\S]*?)<\/b>/.exec(m[2]) || [])[1] ?? m[2]).replace(/\s+/g, ' ').trim(),
  state: attrsOf(`<li${m[1]}>`)['data-state'] || '',
  current: /aria-current="step"/.test(m[1]),
}));

test('#566 the steps on top are exactly Intention · Spec · Plan · Roadmap, each with its state', async () => {
  const app = await editorApp({ doc: 'spec' });
  await open(app, 'spec');
  const steps = stepsOf(app);
  assert.equal(steps.length, 4, `the steps: ${steps.map((s) => s.name).join(' → ')}`);
  assert.match(steps[0].name, /^Intent(ion)?$/);
  assert.deepEqual(steps.slice(1).map((s) => s.name), ['Spec', 'Plan', 'Roadmap']);
  assert.deepEqual(steps.map((s) => s.state.length > 0), [true, true, true, true]);
});

test('#566 in pt-BR the steps on top are Intenção · Spec · Plano · Roadmap, no Construção, Entregue or Manter', async () => {
  const app = await editorApp({ doc: 'spec', lang: 'pt-BR' });
  await open(app, 'spec');
  assert.deepEqual(stepsOf(app).map((s) => s.name), ['Intenção', 'Spec', 'Plano', 'Roadmap']);
});

test('#566 a click on an approved step only shows its document: nothing is approved, written or answered', async () => {
  const app = await editorApp({ doc: 'spec' });
  await open(app, 'spec');
  const head = String(app.el('#docs-editor-head').innerHTML || '');
  const button = fragment(head, 'data-docs-step-open="intent"');
  assert.notEqual(button, '', 'the approved Intention step cannot be clicked');
  await app.click('#t-step-intent', { dataset: { docsStepOpen: 'intent' }, attrs: { 'data-docs-step-open': 'intent' }, within: ['#docs-editor-head', '#docs-editor'] });
  await app.settle(20);
  const current = stepsOf(app).filter((s) => s.current).map((s) => s.name);
  assert.equal(current.length, 1, `current steps: ${current.join(', ')}`);
  assert.match(current[0], /^Intent(ion)?$/);
  const writes = app.apiCalls.map(([n]) => n).filter((n) => ['acceptDoc', 'startRun', 'resolveApproval', 'requestEdit'].includes(n));
  assert.deepEqual(writes, []);
});
