// #384 the next step bar keeps the document's next step (DocsPrimary.primaryAction, fronts/plan/views/docs/docs-primary.js):
// the intent's and the spec's accept named by where it goes ("Go to the Spec" / "Go to the Plan", its title saying it
// accepts / signs the document first; a plan keeps "Accept plan"), never a decision action (those live in the decision
// card, docs-decisions.js). It waits, off with ONE reason, in this order: the writer's changes left to review (#362),
// then the open decisions ("N decisions have no answer yet", "Record the decisions first" once one is answered,
// "Recording…" while the writer records), then the open review notes ("N open notes"). "Apply N notes" is a ghost
// beside it (data-docs-primary="apply_notes", testid docs-apply-notes), never the filled step. The approval gate
// cannot record decisions: only the notes hold its accept. The real docs-primary.js, docs-decisions.js and
// docs-review.js (with docs-sections.js) in a vm with the real i18n; DocsList / DocsPanels reduced to what primaryAction reads.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const DIR = path.join(__dirname, '..', '..', 'views', 'docs');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function load(lang = 'en') {
  const i18n = require('@craftorio/shared/i18n');
  i18n.setLanguage(lang);
  const DocModel = require('@craftorio/shared/doc-model');
  const sandbox = {
    esc,
    t: (...a) => i18n.t(...a),
    I18n: i18n,
    DocModel,
    console,
    DocsList: { isAcceptedStatus: (doc, status) => !!DocModel.isAcceptedStatus(doc, status), runOf: () => null, issueOf: () => null, isDone: () => false },
    DocsPanels: {
      GATE: { intent: { accept: () => i18n.t('docs.accept_intent') }, spec: { accept: () => i18n.t('docs.sign_off_spec') }, plan: { accept: () => i18n.t('docs.accept_plan') } },
      openLabel: (doc) => doc,
    },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const f of ['docs-sections.js', 'docs-review.js', 'docs-decisions.js', 'docs-primary.js']) vm.runInContext(fs.readFileSync(path.join(DIR, f), 'utf8'), sandbox, { filename: f });
  return sandbox;
}
test.afterEach(() => require('@craftorio/shared/i18n').setLanguage('en'));

const WITH_DECISION = '# Spec\n\n## Design\n\nText.\n\n## Open questions\n\n**D1. Offline list?** Should it work offline? **Recommended:** yes.\n- Alternative: no.\n';
const NO_DECISION = '# Spec\n\n## Design\n\nText.\n';
const EDIT_GATE = { step_id: 'edit', edit: { agent: 'writer' }, choices: [{ id: 'review_again' }, { id: 'accept' }, { id: 'stop' }] };
const APPROVAL_GATE = { step_id: 'approval', choices: ['accept', 'revise'] };
const NOTES = [{ anchor: 'design', text: 'Say how.' }, { text: 'A general note.' }];

// the open document: a spec at the writer's edit gate by default
const doc = ({ doc: name = 'spec', md = WITH_DECISION, gate = EDIT_GATE, notes = [], answers = {}, ...rest } = {}) => ({
  doc: name, item: 'write-doc', gate, runId: gate ? 'r1' : null, notes, answers,
  data: { status: 'draft', source: { file: `docs/work/write-doc/${name}.md`, markdown: md }, translation: null }, ...rest,
});
const ITEMS = [{ item: 'write-doc', docs: [{ doc: 'intent', status: 'accepted' }, { doc: 'spec', status: 'draft' }] }];
// the step's label, state and reason, and its ghosts ("Apply N notes", "Review again")
function bar(S, o, review = {}) {
  const p = S.DocsPrimary.primaryAction(o, ITEMS, review);
  const ghosts = [].concat(p.secondary || []).filter(Boolean).map((s) => `${s.label}${s.disabled ? ' (off)' : ''}`);
  return { action: p.action, label: p.label, disabled: !!p.disabled, why: p.disabled ? p.why : '', help: p.help || '', ghosts };
}

test('#384 nothing holds it: the spec\'s sign-off reads "Approve the spec and write the plan", on', () => {
  const S = load();
  // #566: one verb saying both things it does; no help title
  assert.deepEqual(bar(S, doc({ md: NO_DECISION })), { action: 'accept', label: 'Approve the spec and write the plan', disabled: false, why: '', help: '', ghosts: [] });
  assert.deepEqual([bar(S, doc({ doc: 'intent', md: NO_DECISION })).label, bar(S, doc({ doc: 'intent', md: NO_DECISION })).help], ['Approve the intention and write the spec', '']); // #566: new label, no help
  assert.deepEqual([bar(S, doc({ doc: 'plan', md: NO_DECISION })).label, bar(S, doc({ doc: 'plan', md: NO_DECISION })).help], ['Approve the plan', '']); // #566: new label
});

test('#384 the reasons in order: the changes left, then the decisions, then the notes', () => {
  const S = load();
  const all = doc({ notes: NOTES });
  // #566: changes no longer hold the approve; an unanswered decision with a recommended option gives "Apply the 1 recommended", on, no ghost
  assert.deepEqual(bar(S, all, { left: 2, next: null }), { action: 'apply_recommended', label: 'Apply the 1 recommended', disabled: false, why: '', help: '', ghosts: [] });
  // no change left: the open decision
  assert.equal(bar(S, all).action, 'apply_recommended'); // #566: the open decision is applied, not a disabled approve
  // the decision answered, not recorded yet
  assert.equal(bar(S, doc({ notes: NOTES, answers: { D1: { option: 0 } } })).why, 'Record the decisions first');
  // the writer recording it
  assert.equal(bar(S, doc({ notes: NOTES, answers: { D1: { option: 0 } }, recordingDecisions: true })).why, S.DocsDecisions.recordingText());
  // no decision: the open notes
  // #566: minor notes do not hold the approve; no "Apply N notes" ghost
  assert.deepEqual(bar(S, doc({ md: NO_DECISION, notes: NOTES })), { action: 'accept', label: 'Approve the spec and write the plan', disabled: false, why: '', help: '', ghosts: [] });
});

test('#384 the bar never offers a decision action, with decisions open or every one answered', () => {
  const S = load();
  for (const o of [doc(), doc({ answers: { D1: { option: 0 } } }), doc({ gate: null }), doc({ gate: null, answers: { D1: { option: 1 } } })]) {
    const p = bar(S, o);
    assert.equal(['record_decisions', 'accept_recommendation'].includes(p.action), false, JSON.stringify(p));
    assert.equal(/Record|recommendation/.test(`${p.label} ${p.ghosts.join(' ')}`), false, JSON.stringify(p));
  }
  // no run: the open decision with a recommended option is applied, on (#566: no disabled approve "1 decision has no answer yet")
  assert.deepEqual(bar(S, doc({ gate: null })), { action: 'apply_recommended', label: 'Apply the 1 recommended', disabled: false, why: '', help: '', ghosts: [] });
});

// #566: the "Apply N notes" ghost is gone (secondary undefined); a minor note never holds the approve, major ones are applied by the main button
test('#384 no "Apply N notes" ghost: minor notes leave the approve on, major notes make the main button "Apply the N recommended"', () => {
  const S = load();
  const p = S.DocsPrimary.primaryAction(doc({ md: NO_DECISION, notes: NOTES }), ITEMS, {});
  assert.equal(p.secondary, undefined); // #566: no ghost
  assert.equal(p.action, 'accept'); // #566: minor notes do not hold the approve
  const idle = S.DocsPrimary.primaryAction(doc({ md: NO_DECISION, notes: NOTES, gate: null }), ITEMS, {});
  assert.deepEqual([idle.action, idle.secondary], ['accept_without_run', undefined]); // #566: no ghost without a run either
  const major = S.DocsPrimary.primaryAction(doc({ md: NO_DECISION, notes: NOTES.map((n) => ({ ...n, severity: 'major' })) }), ITEMS, {});
  assert.deepEqual([major.action, major.label, !!major.disabled], ['apply_recommended', 'Apply the 2 recommended', false]); // #566: major notes applied
});

test('#384 the approval gate: only what is left to resolve holds its accept (it cannot record decisions)', () => {
  const S = load();
  // #566: the open decision with a recommended option makes the main button "Apply the 1 recommended"
  assert.deepEqual(bar(S, doc({ gate: APPROVAL_GATE })), { action: 'apply_recommended', label: 'Apply the 1 recommended', disabled: false, why: '', help: '', ghosts: [] });
  // #566: minor notes do not hold the accept
  assert.deepEqual(bar(S, doc({ gate: APPROVAL_GATE, md: NO_DECISION, notes: NOTES })), { action: 'accept', label: 'Approve the spec and write the plan', disabled: false, why: '', help: '', ghosts: [] });
});

test('#384 in pt-BR: "Aplicar a 1 recomendada", "Grave as decisões primeiro", no notes ghost, "Aprovar a intenção e escrever a spec"', () => {
  const S = load('pt-BR');
  assert.deepEqual([bar(S, doc()).label, bar(S, doc()).why], ['Aplicar a 1 recomendada', '']); // #566: apply the recommended, on
  assert.equal(bar(S, doc({ answers: { D1: { option: 0 } } })).why, 'Grave as decisões primeiro');
  assert.deepEqual(bar(S, doc({ md: NO_DECISION, notes: NOTES })).ghosts, []); // #566: no "Aplicar N notas" ghost
  assert.equal(bar(S, doc({ doc: 'intent', md: NO_DECISION })).label, 'Aprovar a intenção e escrever a spec'); // #566: new label
});
