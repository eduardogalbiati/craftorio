// #568 Documents: approving starts the next document, and the plan goes to the Roadmap in one step
// (fronts/plan/views/docs/docs.js, docs-primary.js, docs-signoff.js, docs-new-item.js, docs-list.js; proposal
// craftorio-docs assets/issues/documents-simple-flow/proposta.md and its mockup.html; #566 and #567 built the one main
// button per state, this joins the documents):
// 1. approving the intention writes the spec, approving the spec writes the plan, with no other click; "Approve … without
//    writing … now" sits in the editor's ⋯ menu (it approves and starts nothing);
// 2. docs:accept (packages/engine/fronts/plan/domains/docs.js acceptDoc) does NOT refuse changes not marked reviewed
//    (checked before writing these tests), so no engine guard is tested here; the screen marks the writer's changes
//    reviewed when the person approves, and the approve is never held by them;
// 3. the plan: "Approve the plan and create N issues", then, once they are created, the Roadmap step's main button "Put in
//    stage N of the Roadmap" (docs:place-issues, api.placePlanOnRoadmap: today it places them in a new stage at the end,
//    N = the roadmap's stages + 1), or leave them for later (a quiet button that places nothing);
// 4. the New item composer's start: the owner revoked "More options" (PR #680): the choice "Start with an interview"
//    (recommended, already chosen) / "Write directly" is shown open again, as before #568;
// 5. leaving the editor and coming back lands on the same state with the same main button;
// 6. creating the plan's issues fails (the GitHub CLI signed out): the screen says why and what to do and offers "Try
//    again" as its main button (it used to show "Creating the issues… 0 of 4" and then go back with no message);
// 7. Home (a write-doc run's row) and the item cards open the editor at the same step, with the same main button;
// 8. no coloured border on one side of notes, cards or messages (here: a stripe drawn as a narrow ::before/::after bar;
//    border-left and one-sided shadows are already refused by docs-words-566 and renderer-docs-note-answers-567);
// 9. both languages: the new labels in pt-BR, with no English word left ("Escrever a intenção", not "o intent").
// Acceptance tests written before the code: the real page in the renderer harness
// (packages/ui-kit/test/renderer-app-harness.js) with a fake window.api, read through the editor's markup only
// (the helpers as renderer-docs-simple-flow-566.test.js). A "main button" is a <button> of the editor whose class has
// `primary`; a "quiet" one is a button without it. The api calls are recorded by their real names (acceptDoc,
// resolveApproval, startRun, markDocReviewed, choosePlanSignoff, planSignoff, placePlanOnRoadmap).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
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
const ACCEPTED = { intent: 'accepted', spec: 'signed off', plan: 'accepted' };

const at = (ms) => new Date(Date.now() - ms).toISOString();
const review = (notes = []) => ({ ts: at(5000), type: 'step.finished', step_id: 'review', output: { score: notes.length ? 5.5 : 9.5, summary: 'ok', checks: [], notes: notes.map((n) => ({ ...n })) } });
const EDIT_GATE = { ts: at(4000), type: 'approval.requested', approval_id: 'a3', step_id: 'edit', edit: { agent: 'writer' }, choices: [{ id: 'accept' }, { id: 'review_again' }, { id: 'stop' }] };
const runEnded = (status, error = 'stopped') => ({ ts: at(1000), type: 'workflow.finished', status, error: status === 'success' ? null : error });
// #569 write-doc.yaml's issues_blocked: nothing could be created, a yes/no gate whose message has the reason and the next step
const SIGNED_OUT = 'gh: You are not logged into any GitHub hosts. To log in, run: gh auth login';
const ISSUES_BLOCKED = { ts: at(500), type: 'approval.requested', approval_id: 'a9', step_id: 'issues_blocked', choices: [], message: `No issue was created from the plan: ${SIGNED_OUT}. Sign in, then try again.` };
const NOTES = [
  { anchor: 'problem', severity: 'major', text: 'Say who is hurt.' },
  { anchor: 'outcome', severity: 'major', text: 'Say how it is measured.' },
];

// the plan's issues once created, their epic; not on the Roadmap (the sign-off leaves them out: stage 'none', #566)
const CREATED = [11, 12, 13, 14].map((n, k) => ({ number: n, title: `Write doc: ${['Summary calculations', 'Screen and menu entry', 'Docs and version', 'Release notes'][k]}`, url: `https://github.com/o/r/issues/${n}` }));
const EPIC = { number: 10, title: 'Write doc', url: 'https://github.com/o/r/issues/10' };
const CHOICES = { epic: { title: 'Write doc' }, stage: 'none', language: 'en', execution: 'together' };
const doneRecord = (live) => ({ runId: 'r1', item: ITEM, choices: CHOICES, filed: CREATED, result: { created: CREATED, epic: EPIC, stage: null }, live });
// two stages on the Roadmap, none open after the current one: "stage 3" whether the issues join the next open stage or a new one
const ROADMAP = { state: 'planned', stages: [{ id: 's1', name: 'One', items: [] }, { id: 's2', name: 'Two', items: [] }] };

// the Documents screen of p1; `status` the item's documents' statuses (acceptDoc changes them as docs:accept does),
// `ctx.issues` the item's issues as docs:list gives them
async function editorApp({ doc = 'intent', lang = 'en', api = {}, statuses = null, issues = [], stage = null } = {}) {
  const status = { ...(statuses || STATUSES[doc]) };
  const ctx = { status, issues: [...issues] };
  const app = loadApp({
    storage: { 'craftorio.currentProject': 'p1' },
    api: {
      listProjects: async () => [{ id: 'p1', name: 'Project One', repo: 'https://github.com/o/r', folder: 'C:/repo' }],
      getSettings: async () => ({ lastProject: 'p1' }),
      listDocItems: async () => [{
        item: ITEM, stage: stage || doc, title: 'Write doc',
        docs: Object.keys(status).map((d) => ({ doc: d, file: `docs/work/${ITEM}/${d}.md`, status: status[d], translation: null })),
        // the issues created, off the Roadmap (docs:list's `roadmap: false`, doc-item-state.js plan-accepted)
        ...(ctx.issues.length ? { issues: ctx.issues.map((i) => ({ ...i })), roadmap: false } : {}),
      }],
      readDoc: async (_p, item, d) => ({ item, doc: d, status: status[d] || 'draft', source: { file: `docs/work/${item}/${d}.md`, markdown: MD[d] }, translation: null }),
      listDocChanges: async () => ({ changes: [], unreviewed: [], base: 'abc123' }),
      listActiveRuns: async () => [],
      getBacklog: async () => ({ epics: [] }),
      getRoadmap: async () => ROADMAP,
      planSignoff: async () => null,
      choosePlanSignoff: async () => ({}),
      resolveApproval: async () => ({}),
      acceptDoc: async (_p, _item, d) => { status[d] = ACCEPTED[d]; return { commit: 'f1aaaaaaaa', status: ACCEPTED[d] }; },
      startRun: async () => ({ runId: 'r2' }),
      ...api,
    },
  });
  await app.boot();
  if (lang !== 'en') app.sandbox.I18n.setLanguage(lang);
  app.run("showView('docs')");
  await app.settle(10);
  app.ctx = ctx;
  return app;
}

async function open(app, doc, events = []) {
  await app.run(`DocsActions.openDoc('${ITEM}', '${doc}')`);
  await app.settle(10);
  if (events.length) await follow(app, events);
}
async function follow(app, events) {
  await app.run(`DocsActions.follow('r1', ${JSON.stringify(events)})`);
  await app.settle(30);
}
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

// ---- reading the page (as renderer-docs-simple-flow-566.test.js) --------------------------------------------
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
  const tagOpen = html.slice(0, html.indexOf('>') + 1);
  for (const m of tagOpen.replace(/^<[\w-]+/, '').replace(/\/?>$/, '').matchAll(/([\w:-]+)(?:="([^"]*)")?/g)) attrs[m[1]] = m[2] ?? '';
  return attrs;
}
const staticMarkup = (app) => String(app.defs.get('docs')?.markup || '');
const NOT_EDITOR = /^#docs-(new|list|intents|filters|views|sort|lead|chat)/;
const editorElements = (app) => [...app.elements].filter(([k]) => /^#docs-/.test(k) && !NOT_EDITOR.test(k)).map(([, e]) => e);
const editorHtml = (app) => [fragment(staticMarkup(app), 'id="docs-editor-area"'), ...editorElements(app).map((e) => String(e.innerHTML || ''))].join('\n');

function buttonsIn(html) {
  const out = [];
  for (const m of html.matchAll(/<button\b[^>]*>/gi)) {
    const attrs = attrsOf(m[0]);
    if ('hidden' in attrs) continue;
    out.push({ text: text(elementAt(html, m.index)).replace(/\s+/g, ' ').trim(), primary: String(attrs.class || '').split(/\s+/).includes('primary'), disabled: 'disabled' in attrs, attrs });
  }
  return out;
}
const buttons = (app) => buttonsIn(editorHtml(app));
let clicks = 0;
async function clickButton(app, button, within = ['#docs-toolbar-box', '#docs-gate', '#docs-signoff-box', '#docs-editor-head', '#docs-editor']) {
  assert.equal(!!button, true, 'no such button drawn');
  clicks += 1;
  const dataset = {};
  for (const [k, v] of Object.entries(button.attrs)) {
    if (k.startsWith('data-')) dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = v;
  }
  const sel = button.attrs.id ? `#${button.attrs.id}` : `#t-button-${clicks}`;
  await app.click(sel, { dataset, attrs: button.attrs, within });
  await app.settle(20);
}
function stubConfirm(app, answer) {
  app.sandbox.__confirms = [];
  app.sandbox.__confirmAnswer = answer;
  app.run('confirmDialog = function (...a) { window.__confirms.push(a.map(String)); return Promise.resolve(window.__confirmAnswer); };');
  app.run('window.confirm = function (...a) { window.__confirms.push(a.map(String)); return window.__confirmAnswer; };');
}
const mainButtons = (app) => buttons(app).filter((b) => b.primary).map((b) => b.text);
const quietButtons = (app) => buttons(app).filter((b) => !b.primary).map((b) => b.text);
const editorText = (app) => text(editorHtml(app)).replace(/\s+/g, ' ');
const callNames = (app) => app.apiCalls.map(([n]) => n);
const startedDocs = (app) => app.callsTo('startRun').map(([req]) => req?.inputs?.document);

// the editor's ⋯ menu opened (its toggle clicked), as renderer-docs-simple-flow-566.test.js's pauseOffered
async function openMore(app) {
  clicks += 1;
  await app.click(`#t-more-${clicks}`, { dataset: { docsMore: '' }, attrs: { 'data-docs-more': '', 'data-testid': 'docs-more-menu' }, within: ['#docs-toolbar-box', '#docs-editor-head', '#docs-editor'] });
  await app.settle(10);
}
// the ⋯ item's one label (the mockup's aprovarSo), the same the E2E names (docs.feature): its visible text is its name
const APPROVE_ONLY_EN = /^Approve the (intention without writing the spec|spec without writing the plan) now$/;
const APPROVE_ONLY_PT = /^Aprovar a (intenção sem escrever a spec|spec sem escrever o plano) agora$/;
const approveOnly = (app, re = APPROVE_ONLY_EN) => buttons(app).find((b) => re.test(b.text));

// the main button clicked, its label checked first
async function clickMain(app, label) {
  const main = buttons(app).filter((b) => b.primary);
  assert.deepEqual(main.map((b) => b.text), [label]);
  await clickButton(app, main[0]);
}

// ---- 1. approve and go on ------------------------------------------------------------------------------------
for (const [doc, label, next] of [
  ['intent', 'Approve the intention and write the spec', 'spec'],
  ['spec', 'Approve the spec and write the plan', 'plan'],
]) {
  test(`#568 "${label}" at the edit gate starts the ${next}'s writer once the run ends well, with no other click`, async () => {
    const app = await editorApp({ doc });
    await open(app, doc, [review([]), EDIT_GATE]);
    stubConfirm(app, true);
    await clickMain(app, label);
    await follow(app, [runEnded('success')]);
    assert.deepEqual(startedDocs(app), [next]);
  });
}

test('#568 "Approve the intention and write the spec" on an intent no run is writing approves it and starts the spec\'s writer', async () => {
  const app = await editorApp();
  await open(app, 'intent');
  stubConfirm(app, true);
  await clickMain(app, 'Approve the intention and write the spec');
  assert.deepEqual(app.callsTo('acceptDoc').map(([, item, d]) => `${item}/${d}`), [`${ITEM}/intent`]);
  assert.deepEqual(startedDocs(app), ['spec']);
});

test('#568 the editor\'s ⋯ menu offers "Approve the intention without writing the spec now" on a ready intention', async () => {
  const app = await editorApp();
  await open(app, 'intent', [review([]), EDIT_GATE]);
  await openMore(app);
  const offered = approveOnly(app);
  assert.deepEqual(offered ? { text: offered.text, primary: offered.primary } : `missing: ${quietButtons(app).join(' | ')}`,
    { text: 'Approve the intention without writing the spec now', primary: false });
});

test('#568 "Approve … without writing … now" approves the intention (docs:accept, the gate answered accept) and writes no spec', async () => {
  const app = await editorApp();
  await open(app, 'intent', [review([]), EDIT_GATE]);
  stubConfirm(app, true);
  await openMore(app);
  await clickButton(app, approveOnly(app));
  await follow(app, [runEnded('success')]);
  assert.deepEqual({
    accepted: app.callsTo('acceptDoc').map(([, item, d]) => `${item}/${d}`),
    answered: app.callsTo('resolveApproval').map((args) => args[1]),
    started: app.callsTo('startRun').length,
  }, { accepted: [`${ITEM}/intent`], answered: ['accept'], started: 0 });
});

test('#568 "Approve … without writing … now" on a spec no run is writing approves it and writes no plan', async () => {
  const app = await editorApp({ doc: 'spec' });
  await open(app, 'spec');
  stubConfirm(app, true);
  await openMore(app);
  await clickButton(app, approveOnly(app));
  assert.deepEqual({ accepted: app.callsTo('acceptDoc').map(([, item, d]) => `${item}/${d}`), started: app.callsTo('startRun').length }, { accepted: [`${ITEM}/spec`], started: 0 });
});

// ---- 2. the writer's changes left to review: approving marks them reviewed (docs:accept refuses nothing) -----
const SHAS = ['c1aaaaaaaa', 'c2bbbbbbbb'];
const withChanges = () => ({
  listDocChanges: async () => ({
    changes: SHAS.map((commit, k) => ({ commit, messageId: `req-${k + 1}`, subject: `Change ${k + 1}`, files: [`docs/work/${ITEM}/intent.md`], undone: false })),
    unreviewed: [...SHAS], base: 'abc123',
  }),
  markDocReviewed: async (_runId, commit) => ({ commit }),
});

test('#568 two changes not yet reviewed never hold the approve: its main button is on', async () => {
  const app = await editorApp({ api: withChanges() });
  await open(app, 'intent', [review([]), EDIT_GATE]);
  const main = buttons(app).filter((b) => b.primary);
  assert.deepEqual(main.map((b) => [b.text, b.disabled]), [['Approve the intention and write the spec', false]]);
});

test('#568 approving marks each change not yet reviewed as reviewed before docs:accept', async () => {
  const app = await editorApp({ api: withChanges() });
  await open(app, 'intent', [review([]), EDIT_GATE]);
  stubConfirm(app, true);
  await clickMain(app, 'Approve the intention and write the spec');
  const names = callNames(app);
  assert.deepEqual(app.callsTo('markDocReviewed').map(([runId, commit]) => `${runId}:${commit}`).sort(), SHAS.map((c) => `r1:${c}`));
  assert.equal(names.lastIndexOf('markDocReviewed') < names.indexOf('acceptDoc'), true, `calls in order: ${names.join(', ')}`);
});

// ---- 3. the plan: approve and create the issues, then the Roadmap step -------------------------------------
// the plan approved at its edit gate; planSignoff answers `record` for the run (the issues filed, or not)
async function approvePlan({ lang = 'en', record = () => null, label = 'Approve the plan and create 4 issues', api = {} } = {}) {
  const app = await editorApp({
    doc: 'plan', lang,
    api: { planSignoff: async (_p, _item, runId) => (runId ? record(app) : null), ...api },
  });
  await open(app, 'plan', [review([]), EDIT_GATE]);
  stubConfirm(app, true);
  await clickMain(app, label);
  return app;
}
// the record polled once after the accept (docs-signoff.js POLL_MS 1.5 s), the run then ended well
async function issuesCreated(lang = 'en') {
  const app = await approvePlan({
    lang,
    label: lang === 'en' ? 'Approve the plan and create 4 issues' : 'Aprovar o plano e criar 4 issues',
    record: (a) => { a.ctx.issues = CREATED; return doneRecord(true); },
  });
  await wait(1700);
  await app.settle(30);
  await follow(app, [{ ts: at(800), type: 'step.finished', step_id: 'file_issues', output: { filed: CREATED } }, runEnded('success')]);
  await wait(50);
  await app.settle(30);
  return app;
}

test('#568 approving the plan sends the sign-off\'s choices, then docs:accept, then answers its gate', async () => {
  const app = await approvePlan();
  const names = callNames(app).filter((n) => ['choosePlanSignoff', 'acceptDoc', 'resolveApproval'].includes(n));
  assert.deepEqual(names, ['choosePlanSignoff', 'acceptDoc', 'resolveApproval']);
});

test('#568 once the plan\'s issues are created the one main button is "Put in stage 3 of the Roadmap"', async () => {
  const app = await issuesCreated();
  assert.deepEqual(mainButtons(app), ['Put in stage 3 of the Roadmap'], `the screen: ${editorText(app).slice(0, 500)}`);
});

test('#568 in pt-BR once the plan\'s issues are created the one main button is "Colocar na etapa 3 do Roadmap"', async () => {
  const app = await issuesCreated('pt-BR');
  assert.deepEqual(mainButtons(app), ['Colocar na etapa 3 do Roadmap'], `a tela: ${editorText(app).slice(0, 500)}`);
});

// the plan approved earlier, its issues created and off the Roadmap; opened again with no run on it
async function plannedApp({ lang = 'en', api = {} } = {}) {
  const app = await editorApp({
    doc: 'plan', lang, statuses: { intent: 'accepted', spec: 'signed off', plan: 'accepted' }, issues: CREATED,
    api: {
      planSignoff: async () => doneRecord(false), // the latest sign-off of the item (no run) or the run's record alike
      placePlanOnRoadmap: async () => ({ ...doneRecord(false), choices: { ...CHOICES, stage: 'new' }, result: { created: CREATED, epic: EPIC, stage: { id: 's3', number: 3 } } }),
      ...api,
    },
  });
  await open(app, 'plan');
  await app.settle(30);
  return app;
}

test('#568 "Put in stage 3 of the Roadmap" places the plan\'s issues (docs:place-issues for its run)', async () => {
  const app = await plannedApp();
  await clickMain(app, 'Put in stage 3 of the Roadmap');
  assert.deepEqual(app.callsTo('placePlanOnRoadmap').map(([p, runId]) => `${p}:${runId}`), ['p1:r1']);
});

test('#568 beside "Put in stage 3 of the Roadmap" a quiet button leaves the issues for later', async () => {
  const app = await plannedApp();
  const later = quietButtons(app).filter((b) => /\blater\b|off the roadmap|not now/i.test(b));
  assert.equal(later.length, 1, `the quiet buttons: ${quietButtons(app).join(' | ')}`);
});

test('#568 leaving the issues for later places nothing on the Roadmap', async () => {
  const app = await plannedApp();
  const later = buttons(app).find((b) => !b.primary && /\blater\b|off the roadmap|not now/i.test(b.text));
  await clickButton(app, later);
  assert.equal(app.callsTo('placePlanOnRoadmap').length, 0);
});

test('#568 in pt-BR the quiet way to leave the issues for later is in Portuguese', async () => {
  const app = await plannedApp({ lang: 'pt-BR' });
  const later = quietButtons(app).filter((b) => /\bdepois\b|fora do roadmap|agora não/i.test(b));
  assert.equal(later.length, 1, `os botões discretos: ${quietButtons(app).join(' | ')}`);
});

// ---- 4. a new idea starts directly ---------------------------------------------------------------------------
const COMPOSER_CHAIN = ['#docs-new-item', '[data-testid="docs-new-item"]', '#docs-list-area', '#view-docs'];
async function type(app, id, value) {
  const target = app.el(`#${id}`);
  target.value = value;
  target.dataset.testid = id;
  const ev = { type: 'input', target, currentTarget: target, preventDefault() {}, stopPropagation() { this.stopped = true; } };
  for (const node of [target, ...COMPOSER_CHAIN.map((s) => app.el(s))]) {
    if (ev.stopped) break;
    ev.currentTarget = node;
    await node.oninput?.(ev);
    for (const fn of node.listeners.input || []) await fn(ev);
  }
  await app.settle(10);
}
const press = async (app, sel, opts = {}) => { await app.click(sel, { within: COMPOSER_CHAIN, ...opts }); await app.settle(20); };
const composerHtml = (app) => String(app.el('#docs-new-item').innerHTML || '');
const IDEA = 'I want to export the runs to a CSV file, with the filter the screen shows.';
async function composer(lang = 'en') {
  const app = await editorApp({ lang, api: { readDoc: async () => { throw new Error('not written yet'); }, startRun: async () => ({ runId: 'r9' }) } });
  app.run("showView('docs')");
  await app.settle(20);
  return app;
}
// whether the element carrying `mark` is inside a hidden element or a closed <details>
function concealed(html, mark) {
  const i = html.indexOf(mark);
  if (i < 0) return true;
  for (const m of html.matchAll(/<([a-zA-Z][\w-]*)\b[^>]*>/g)) {
    if (m.index > i) break;
    const attrs = attrsOf(m[0]);
    const closed = ('hidden' in attrs) || (m[1].toLowerCase() === 'details' && !('open' in attrs));
    if (closed && m.index + elementAt(html, m.index).length > i) return true;
  }
  return false;
}

// the composer's how-to-start choices as drawn: [id, checked]
const howChoices = (html) => elementsWith(html, 'data-docs-how=').map((b) => [attrsOf(b)['data-docs-how'], attrsOf(b)['aria-checked']]);

test('#568 the New item composer starts with the interview by default: the writer is asked for it (PR #680)', async () => {
  const app = await composer();
  await type(app, 'docs-new-idea', IDEA);
  await press(app, '#docs-new-start', { dataset: { testid: 'docs-new-start' } });
  const [req] = app.callsTo('startRun').map(([r]) => r);
  assert.notEqual(req, undefined, 'the composer started no writer');
  assert.equal(req.inputs?.interview, true, `the writer's inputs: ${JSON.stringify(req.inputs)}`);
});

test('#568 the New item composer shows "Start with an interview" (chosen) and "Write directly" open, no "More options"', async () => {
  const app = await composer();
  const html = composerHtml(app);
  assert.deepEqual({
    choices: howChoices(html),
    interviewShown: !concealed(html, 'data-testid="docs-new-how-interview"'),
    directShown: !concealed(html, 'data-testid="docs-new-how-direct"'),
    more: /\bMore options\b/.test(text(html)),
  }, { choices: [['interview', 'true'], ['direct', 'false']], interviewShown: true, directShown: true, more: false }, `the composer: ${text(html).slice(0, 400)}`);
});

test('#568 "Write directly" picked in the composer: the writer is asked for no interview', async () => {
  const app = await composer();
  await type(app, 'docs-new-idea', IDEA);
  await press(app, '[data-docs-how="direct"]', { dataset: { docsHow: 'direct' } });
  await press(app, '#docs-new-start', { dataset: { testid: 'docs-new-start' } });
  const [req] = app.callsTo('startRun').map(([r]) => r);
  assert.notEqual(req, undefined, 'the composer started no writer');
  assert.equal(req.inputs?.interview === true, false, `the writer was asked for an interview: ${JSON.stringify(req.inputs)}`);
});

test('#568 in pt-BR the composer\'s main action is "Escrever a intenção", its choices open with no "Mais opções"', async () => {
  const app = await composer('pt-BR');
  const go = String(app.el('#docs-new-start').textContent || '').trim() || text(fragment(composerHtml(app), 'data-testid="docs-new-start"'));
  const shown = text(composerHtml(app));
  assert.deepEqual({ go, interview: shown.includes('Começar com entrevista'), more: /\bMais opções\b/.test(shown) }, { go: 'Escrever a intenção', interview: true, more: false });
});

// ---- 5. coming back: the same state, the same main button -----------------------------------------------------
// the intention waiting at its run's edit gate, reviewed with `notes`: the run, its gate and the recorded verdict as
// docs:list, the active runs and docs:changes give them to an editor opened again
const atGate = (notes = []) => ({
  listDocItems: async () => [{ item: ITEM, stage: 'intent', title: 'Write doc', runId: 'r1', runDoc: 'intent', runStatus: 'waiting', runStep: 'edit', gate: { step: 'edit' },
    docs: [{ doc: 'intent', file: `docs/work/${ITEM}/intent.md`, status: 'draft', translation: null }] }],
  listActiveRuns: async () => [{ runId: 'r1', gates: [{ approval_id: 'a3', step_id: 'edit', edit: { agent: 'writer' }, choices: [{ id: 'accept' }, { id: 'review_again' }, { id: 'stop' }] }] }],
  listDocChanges: async () => ({ changes: [], unreviewed: [], base: 'abc123', review: { visit: 1, output: review(notes).output, reviewed: [] } }),
});
async function back(app) {
  await app.click('#t-back', { dataset: { docsBack: '' }, attrs: { 'data-docs-back': '' }, within: ['#docs-editor-head', '#docs-editor'] });
  await app.settle(20);
}
const openRun = async (app) => { await app.run(`DocsActions.openDoc('${ITEM}', 'intent', { runId: 'r1' })`); await app.settle(30); };

for (const [notes, label] of [[[], 'Approve the intention and write the spec'], [NOTES, 'Apply the 2 recommended']]) {
  test(`#568 leaving the editor and coming back lands on the same main button ("${label}")`, async () => {
    const app = await editorApp({ api: atGate(notes) });
    await openRun(app);
    const before = mainButtons(app);
    await back(app);
    await openRun(app);
    assert.deepEqual({ before, after: mainButtons(app) }, { before: [label], after: [label] });
  });
}

test('#568 a plan whose issues were created, opened again, has the one main button "Put in stage 3 of the Roadmap"', async () => {
  const app = await plannedApp();
  assert.deepEqual(mainButtons(app), ['Put in stage 3 of the Roadmap']);
});

test('#568 left during the Roadmap step and opened again, the plan is still at "Put in stage 3 of the Roadmap"', async () => {
  const app = await plannedApp();
  await back(app);
  await open(app, 'plan');
  await app.settle(30);
  assert.deepEqual(mainButtons(app), ['Put in stage 3 of the Roadmap']);
});

// ---- 6. creating the issues fails --------------------------------------------------------------------------
test('#568 the plan\'s issues blocked (the GitHub CLI signed out): the one main button is "Try again"', async () => {
  const app = await approvePlan({ record: () => ({ runId: 'r1', item: ITEM, choices: CHOICES, live: true }) });
  await follow(app, [ISSUES_BLOCKED]);
  assert.deepEqual(mainButtons(app), ['Try again']);
});

test('#568 the plan\'s issues blocked: the screen says why (the CLI\'s words) and what to do', async () => {
  const app = await approvePlan({ record: () => ({ runId: 'r1', item: ITEM, choices: CHOICES, live: true }) });
  await follow(app, [ISSUES_BLOCKED]);
  const shown = editorText(app);
  assert.equal(shown.includes('gh auth login'), true, `the screen: ${shown.slice(0, 600)}`);
  assert.match(shown, /sign in|log in/i, `the screen: ${shown.slice(0, 600)}`);
});

test('#568 "Try again" at the blocked issues answers the gate yes (the issues filed again)', async () => {
  const app = await approvePlan({ record: () => ({ runId: 'r1', item: ITEM, choices: CHOICES, live: true }) });
  await follow(app, [ISSUES_BLOCKED]);
  const retry = buttons(app).find((b) => b.text === 'Try again');
  await clickButton(app, retry);
  assert.deepEqual(app.callsTo('resolveApproval').map((args) => [args[0], args[1]]).slice(-1), [['a9', true]]);
});

test('#568 in pt-BR the plan\'s issues blocked: the one main button is "Tentar de novo"', async () => {
  const app = await approvePlan({ lang: 'pt-BR', label: 'Aprovar o plano e criar 4 issues', record: () => ({ runId: 'r1', item: ITEM, choices: CHOICES, live: true }) });
  await follow(app, [ISSUES_BLOCKED]);
  assert.deepEqual(mainButtons(app), ['Tentar de novo']);
});

// the filer's step failed and the run ended failed: nothing created, the record no longer live. Two shapes the engine
// emits (packages/engine/engine/workflow.js): a step.finished with error: true only when the supervisor redirects the
// step; when it gives up at once, only the workflow.finished failed with the error follows the step.started
const FILING_STARTED = { ts: at(900), type: 'step.started', step_id: 'file_issues', visit: 1 };
const FILING_ERROR = { ts: at(800), type: 'step.finished', step_id: 'file_issues', visit: 1, error: true, output: { error: SIGNED_OUT } };
const FAILED_SHAPES = {
  'the step\'s error, then the run failed': [FILING_STARTED, FILING_ERROR, runEnded('failed', SIGNED_OUT)],
  'only the run failed, no error event of the step': [FILING_STARTED, runEnded('failed', SIGNED_OUT)],
};
const FAILED_RECORD = () => ({ runId: 'r1', item: ITEM, choices: CHOICES, live: false });
async function filingFailed(events) {
  const app = await approvePlan({ record: FAILED_RECORD });
  await follow(app, events);
  await wait(1700);
  await app.settle(30);
  return app;
}
// the alert as drawn anywhere in the editor (it goes to #docs-gate, under the document)
const failedShown = (app) => editorHtml(app).includes('data-testid="signoff-failed"');

for (const [shape, events] of Object.entries(FAILED_SHAPES)) {
  test(`#568 the run ends failed while creating the plan's issues (${shape}): the screen says why, never "0 of 4" left`, async () => {
    const app = await filingFailed(events);
    const shown = editorText(app);
    assert.deepEqual({ why: shown.includes('gh auth login'), stuck: /\b0 of 4\b/.test(shown) }, { why: true, stuck: false }, `the screen: ${shown.slice(0, 600)}`);
  });

  test(`#568 the run ends failed while creating the plan's issues (${shape}): the one main button is "Try again"`, async () => {
    const app = await filingFailed(events);
    assert.deepEqual(mainButtons(app), ['Try again']);
  });
}

test('#568 the filer redirected after an error, then filing the issues and the run ending well: no failure is shown', async () => {
  const app = await approvePlan({ record: (a) => (a.ctx.filed ? doneRecord(true) : { runId: 'r1', item: ITEM, choices: CHOICES, live: true }) });
  await follow(app, [FILING_STARTED, FILING_ERROR]);
  app.ctx.filed = true;
  app.ctx.issues = CREATED;
  await follow(app, [
    { ts: at(700), type: 'step.started', step_id: 'file_issues', visit: 2 },
    { ts: at(600), type: 'step.finished', step_id: 'file_issues', visit: 2, output: { filed: CREATED } },
    runEnded('success'),
  ]);
  await wait(1700);
  await app.settle(30);
  assert.deepEqual({ failed: failedShown(app), main: mainButtons(app) }, { failed: false, main: ['Put in stage 3 of the Roadmap'] }, `the screen: ${editorText(app).slice(0, 600)}`);
});

test('#568 left after the run failed creating the plan\'s issues and opened again: still the reason and "Try again"', async () => {
  const events = FAILED_SHAPES['only the run failed, no error event of the step'];
  const app = await filingFailed(events);
  await back(app);
  // opened again on the run, its recorded events read again (as DocsActions.follow gives them)
  await app.run(`DocsActions.openDoc('${ITEM}', 'plan', { runId: 'r1' })`);
  await app.settle(10);
  await follow(app, [review([]), EDIT_GATE, { ts: at(950), type: 'approval.resolved', approval_id: 'a3', choice: 'accept' }, ...events]);
  await wait(1700);
  await app.settle(30);
  assert.deepEqual({ failed: failedShown(app), main: mainButtons(app) }, { failed: true, main: ['Try again'] }, `the screen: ${editorText(app).slice(0, 600)}`);
});

// the card (or the Intents list) opens a plan whose run has ended with no run id: docs:list gives `runId` only for an
// active run (packages/engine/fronts/plan/channels/docs.js), so the plan's latest sign-off record (docs:plan-signoff with
// no run, its runId r1, not live, nothing filed) and that run's events (runEvents) are what the screen can read
test('#568 left after the run failed creating the plan\'s issues and opened again with no run id (its card): still the reason and "Try again"', async () => {
  const events = [review([]), EDIT_GATE, { ts: at(950), type: 'approval.resolved', approval_id: 'a3', choice: 'accept' }, FILING_STARTED, runEnded('failed', SIGNED_OUT)];
  const app = await approvePlan({
    record: FAILED_RECORD,
    api: {
      planSignoff: async () => FAILED_RECORD(), // the run's record and the item's latest alike
      runEvents: async (runId) => (runId === 'r1' ? events.map((e) => ({ ...e })) : []),
    },
  });
  await follow(app, events.slice(3));
  await wait(1700);
  await app.settle(30);
  await back(app);
  await open(app, 'plan');
  await wait(1700);
  await app.settle(30);
  assert.deepEqual({ failed: failedShown(app), main: mainButtons(app) }, { failed: true, main: ['Try again'] }, `the screen: ${editorText(app).slice(0, 600)}`);
});

// the plan's issues filed after the failed run (Try again through the Product Owner): the plan names each step's issue
const PLAN_FILED = '# Plan: Write doc\n\n## Order of work\n\n1. Summary calculations (#11)\n2. Screen and menu entry (#12)\n3. Docs and version (#13)\n4. Release notes (#14)\n';
// the run failed filing the plan's issues, the editor left; `filedSince(app)` then changes what the screen reads (the
// item's issues, the plan's text), `backlog` holds the sign-off's preview unread until released; opened again from its card
// (the plan's text through MD.plan, which editorApp's readDoc reads; given back after the test)
async function reopenedAfterFailure(t, { filedSince = () => {}, backlog = null } = {}) {
  const events = [review([]), EDIT_GATE, { ts: at(950), type: 'approval.resolved', approval_id: 'a3', choice: 'accept' }, FILING_STARTED, runEnded('failed', SIGNED_OUT)];
  const planMd = MD.plan;
  t.after(() => { MD.plan = planMd; });
  let reopened = false;
  const app = await approvePlan({
    record: FAILED_RECORD,
    api: {
      planSignoff: async () => FAILED_RECORD(),
      runEvents: async (runId) => (runId === 'r1' ? events.map((e) => ({ ...e })) : []),
      getBacklog: async () => (backlog && reopened ? backlog : { epics: [] }),
    },
  });
  await follow(app, events.slice(3));
  await wait(1700);
  await app.settle(30);
  await back(app);
  filedSince(app, (md) => { MD.plan = md; });
  reopened = true;
  await reopen(app);
  return app;
}
// the list read again (docs:list), then the plan opened with no run id, as its card opens it
async function reopen(app) {
  await app.run("showView('docs')");
  await app.settle(20);
  await open(app, 'plan');
  await wait(1700);
  await app.settle(30);
}
const tryAgainShown = (app) => mainButtons(app).includes('Try again') || quietButtons(app).includes('Try again');

test('#568 reopened from its card once the item knows its issues (filed since the failed run): no failure, no "Try again"', async (t) => {
  const app = await reopenedAfterFailure(t, { filedSince: (a) => { a.ctx.issues = CREATED; } });
  assert.deepEqual({ failed: failedShown(app), tryAgain: tryAgainShown(app) }, { failed: false, tryAgain: false }, `the screen: ${editorText(app).slice(0, 600)}`);
});

test('#568 reopened from its card, the preview not read yet: the recalled failure and "Try again" stay', async (t) => {
  const app = await reopenedAfterFailure(t, { filedSince: (_a, setPlan) => setPlan(PLAN_FILED), backlog: new Promise(() => {}) });
  assert.deepEqual({ failed: failedShown(app), main: mainButtons(app) }, { failed: true, main: ['Try again'] }, `the screen: ${editorText(app).slice(0, 600)}`);
});

test('#568 reopened from its card, the recalled failure goes once the preview is read with nothing left to create', async (t) => {
  let release = null;
  const backlog = new Promise((r) => { release = r; });
  const app = await reopenedAfterFailure(t, { filedSince: (_a, setPlan) => setPlan(PLAN_FILED), backlog });
  const before = failedShown(app);
  release({ epics: [] });
  await wait(50);
  await app.settle(30);
  assert.deepEqual({ before, after: failedShown(app), tryAgain: tryAgainShown(app) }, { before: true, after: false, tryAgain: false }, `the screen: ${editorText(app).slice(0, 600)}`);
});

test('#568 "Try again" on the plan reopened from its card, the Product Owner filing the issues: opened again, no failure', async (t) => {
  const app = await reopenedAfterFailure(t);
  await clickMain(app, 'Try again');
  app.ctx.issues = CREATED; // the Product Owner filed them; docs:list now gives them
  await back(app);
  await reopen(app);
  assert.deepEqual({ failed: failedShown(app), tryAgain: tryAgainShown(app) }, { failed: false, tryAgain: false }, `the screen: ${editorText(app).slice(0, 600)}`);
});

// ---- 7. Home and the item cards open the same step -------------------------------------------------------
test('#568 Home\'s row of the intention\'s run opens the editor at "Approve the intention and write the spec"', async () => {
  const app = await editorApp({ api: atGate() });
  app.run(`state.runs.set('r1', { run: { runId: 'r1', file: 'write-doc.yaml', workflow: 'write-doc', projectId: 'p1', inputs: { item: '${ITEM}', document: 'intent' } } })`);
  await app.run("openHomeRun('r1')");
  await app.settle(30);
  assert.deepEqual(mainButtons(app), ['Approve the intention and write the spec']);
});

// a card's button that opens it (its filled one, else its first), clicked through #docs-list with its own data-* attributes
async function openCard(app) {
  const card = elementsWith(String(app.el('#docs-list').innerHTML || ''), 'data-testid="docs-item-card"').find((c) => attrsOf(c)['data-item'] === ITEM) || '';
  const all = buttonsIn(fragment(card, 'docs-item-actions'));
  const filled = all.find((b) => b.primary) || all[0];
  assert.notEqual(filled, undefined, `no button on the card: ${text(card)}`);
  const dataset = {};
  for (const [k, v] of Object.entries(filled.attrs)) if (k.startsWith('data-')) dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = v;
  await app.click('#docs-list', { dataset });
  await app.settle(30);
}

test('#568 the card of the intention waiting at its gate opens the editor at "Approve the intention and write the spec"', async () => {
  const app = await editorApp({ api: atGate() });
  await openCard(app);
  assert.deepEqual(mainButtons(app), ['Approve the intention and write the spec']);
});

test('#568 the card of a plan whose issues were created opens the editor at "Put in stage 3 of the Roadmap"', async () => {
  const app = await editorApp({
    doc: 'plan', stage: 'build', statuses: { intent: 'accepted', spec: 'signed off', plan: 'accepted' }, issues: CREATED,
    api: { planSignoff: async () => doneRecord(false) },
  });
  await openCard(app);
  await app.settle(30);
  const opened = app.callsTo('readDoc').map(([, item, d]) => `${item}/${d}`);
  assert.deepEqual(mainButtons(app), ['Put in stage 3 of the Roadmap'], `documents read after the card's click: ${opened.join(', ') || 'none (the editor did not open)'}`);
});

// the plan accepted, its issues created off the Roadmap, its run over: Home (the view `dashboard`) of p1
const PLACED_PLAN = { doc: 'plan', stage: 'build', statuses: { intent: 'accepted', spec: 'signed off', plan: 'accepted' }, issues: CREATED, api: { planSignoff: async () => doneRecord(false) } };
const homeBody = (app) => String(app.el('#home-body').innerHTML || '');
const homeRows = (app) => elementsWith(homeBody(app), 'data-testid="home-needs-item"').map((r) => text(r).replace(/\s+/g, ' ').trim());

test('#568 Home lists the plan whose issues wait off the Roadmap: its title, "Ready for the Roadmap" and "Open plan"', async () => {
  const app = await editorApp(PLACED_PLAN);
  app.run("showView('dashboard')");
  await app.settle(30);
  const rows = homeRows(app).filter((r) => r.includes('Write doc'));
  assert.equal(rows.length, 1, `the "What needs you" rows: ${homeRows(app).join(' | ') || 'none'}`);
  assert.deepEqual({ ready: rows[0].includes('Ready for the Roadmap'), open: rows[0].includes('Open plan'), button: homeBody(app).includes(`data-home-plan="${ITEM}"`) }, { ready: true, open: true, button: true }, rows[0]);
});

test('#568 Home lists no Roadmap row for a plan whose issues are not created yet', async () => {
  const app = await editorApp({ ...PLACED_PLAN, issues: [] });
  app.run("showView('dashboard')");
  await app.settle(30);
  assert.equal(homeBody(app).includes('data-home-plan='), false, `the "What needs you" rows: ${homeRows(app).join(' | ') || 'none'}`);
});

test('#568 Home\'s "Open plan" opens the plan\'s editor at "Put in stage 3 of the Roadmap"', async () => {
  const app = await editorApp(PLACED_PLAN);
  app.run("showView('dashboard')");
  await app.settle(30);
  await app.click('[data-home-plan]', { dataset: { homePlan: ITEM }, attrs: { 'data-home-plan': ITEM }, within: ['#view-dashboard'] });
  await app.settle(30);
  assert.deepEqual({ view: app.state().view, main: mainButtons(app) }, { view: 'docs', main: ['Put in stage 3 of the Roadmap'] });
});

// an accepted plan with no run whose issues are still to create, opened from its card: its button names them
test('#568 an accepted plan whose issues are still to create has the one main button "Approve the plan and create 4 issues"', async () => {
  const app = await editorApp({ doc: 'plan', stage: 'build', statuses: { intent: 'accepted', spec: 'signed off', plan: 'accepted' } });
  await open(app, 'plan');
  await app.settle(30);
  assert.deepEqual(mainButtons(app), ['Approve the plan and create 4 issues'], `the screen: ${editorText(app).slice(0, 500)}`);
});

// the accepted plan's preview read with nothing left to create (each step names its issue, e.g. filed by the Product
// Owner), its item listing none yet: approving again is no step of it (docs-primary.js's label from signoffAccept)
test('#568 an accepted plan with nothing left to create never offers "Approve the plan" again as its main button', async (t) => {
  const planMd = MD.plan;
  t.after(() => { MD.plan = planMd; });
  MD.plan = PLAN_FILED;
  const app = await editorApp({ doc: 'plan', stage: 'build', statuses: { intent: 'accepted', spec: 'signed off', plan: 'accepted' } });
  await open(app, 'plan');
  await app.settle(30);
  const before = app.apiCalls.length;
  const main = buttons(app).find((b) => b.primary);
  if (main) await clickButton(app, main);
  const names = app.apiCalls.slice(before).map(([n]) => n);
  assert.deepEqual({ approveAgain: mainButtons(app).filter((b) => /^Approve the plan\b/.test(b)), deadMain: !!main && !names.length },
    { approveAgain: [], deadMain: false }, `the main buttons: ${mainButtons(app).join(' | ')}; calls after its click: ${names.join(', ') || 'none'}`);
});

// the menu's Documents entry from an open document: the list on its Items tab, even when the Intents tab was chosen
test('#568 leaving a document through the menu\'s Documents lands on the Items tab, never on Intents', async () => {
  const app = await editorApp();
  await app.click('#docs-views', { dataset: { docsView: 'intents' }, attrs: { 'data-docs-view': 'intents' } });
  await app.settle(10);
  const before = app.el('#docs-intents').classList.contains('hidden');
  await open(app, 'intent');
  app.run("viewRegistry.get('docs').fromMenu(); showView('docs')");
  await app.settle(30);
  assert.deepEqual({
    intentsBefore: before ? 'hidden' : 'shown',
    items: app.el('#docs-list').classList.contains('hidden') ? 'hidden' : 'shown',
    intents: app.el('#docs-intents').classList.contains('hidden') ? 'hidden' : 'shown',
    editor: app.el('#docs-editor-area').classList.contains('hidden') ? 'hidden' : 'shown',
  }, { intentsBefore: 'shown', items: 'shown', intents: 'hidden', editor: 'hidden' });
});

// ---- 8. no coloured stripe on one side, drawn as a narrow bar ----------------------------------------------------
test('#568 no note, card or message of the docs styles draws a coloured bar on its left (a narrow ::before / ::after)', () => {
  const dir = path.join(__dirname, '..', '..', 'views', 'docs');
  const found = [];
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.css'))) {
    const css = fs.readFileSync(path.join(dir, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      if (!/::?(before|after)\b/.test(m[1])) continue;
      const d = m[2];
      const atLeft = /(?:^|;)\s*(left|inset-inline-start)\s*:\s*0(px)?\s*(;|$)/.test(d);
      const narrow = /(?:^|;)\s*(width|inline-size)\s*:\s*[1-6]px\b/.test(d);
      const tall = /(?:^|;)\s*(top\s*:\s*0|bottom\s*:\s*0|height\s*:\s*100%|inset\s*:)/.test(d);
      const painted = /(?:^|;)\s*background(-color)?\s*:\s*(?!transparent|none)/.test(d);
      if (atLeft && narrow && tall && painted) found.push(`${file}: ${m[1].trim()}`);
    }
  }
  assert.deepEqual(found, []);
});

// ---- 9. both languages -------------------------------------------------------------------------------------
test('#568 in pt-BR the ⋯ menu\'s approve without writing reads "Aprovar a intenção sem escrever a spec agora"', async () => {
  const app = await editorApp({ lang: 'pt-BR' });
  await open(app, 'intent', [review([]), EDIT_GATE]);
  await openMore(app);
  const offered = approveOnly(app, APPROVE_ONLY_PT);
  assert.equal(offered?.text || `missing: ${quietButtons(app).join(' | ')}`, 'Aprovar a intenção sem escrever a spec agora');
});

test('#568 in pt-BR the plan opened again at the Roadmap step reads "Colocar na etapa 3 do Roadmap", no English left', async () => {
  const app = await plannedApp({ lang: 'pt-BR' });
  const main = mainButtons(app);
  assert.deepEqual(main, ['Colocar na etapa 3 do Roadmap']);
  assert.equal(main.some((b) => /\b(put|stage|later|try again)\b/i.test(b)), false);
});
