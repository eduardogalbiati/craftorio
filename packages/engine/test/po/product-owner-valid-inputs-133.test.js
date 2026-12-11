// #133: a Product Owner plan keeps only the inputs its workflow would accept, and the PO's prompt names
// the allowed values of each enum input. Acceptance tests written before the code, on the real bundled
// workflows/feature.yaml (`no_tests`: enum [continue, ask], default ask since #573).
// Seams: productOwner.normalizeAnswer and ask (the model stubbed at providers.runTurn).
// Contract the developer provides (chosen here):
// - a group input its workflow declares with an `enum` and whose value is not one of it (the same rule
//   as packages/engine/engine/run/setup.js resolveInputs), or an input the group's workflow does not
//   declare (when the workflow's `inputs` are known), is not copied to the normalized group's `inputs`;
// - the plan says what was dropped and why: a line in that group's existing `warnings` array (strings)
//   naming the input (and, for an enum value, its allowed values, e.g.
//   'Input "no_tests" dropped: true is not one of continue, ask');
// - the plan turn's prompt lists, for each enum input of a workflow, its allowed values on the same
//   line as the input's name (e.g. "no_tests (continue | ask)").
// packages/shared/run-inputs.js `chosen` keeps an undeclared input (#785, the drawer applies it too):
// the drop happens in the PO's group inputs, not in that shared filter.
process.env.CRAFTORIO_MOCK_DELAY_SCALE ??= '0.05';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const yaml = require('js-yaml');
const productOwner = require('../../domains/po/product-owner');

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const FEATURE = (() => {
  const doc = yaml.load(fs.readFileSync(path.join(ROOT, 'workflows', 'feature.yaml'), 'utf8'));
  return { file: 'feature.yaml', name: doc.metadata.name, inputs: doc.inputs };
})();
const ISSUES = [{ number: 1, state: 'open', title: 'Login page', labels: [{ name: 'complexity:2' }], body: 'x'.repeat(200) }];

const group = (extra = {}) => ({ name: 'One', issues: [1], workflow: 'feature.yaml', reason: 'r', stage: 1, ...extra });
const normalized = (raw) => productOwner.normalizeAnswer({ summary: 'ok', groups: [raw], conflicts: [], enrich: [] }, { issues: ISSUES, history: [], workflows: [FEATURE] }).groups[0];
const warningsOf = (g) => (g.warnings || []).map(String);

function tmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'po-133-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  return dir;
}
function stubModel(t, answer) {
  const providers = require('../../engine/providers');
  const original = providers.runTurn;
  t.after(() => { providers.runTurn = original; });
  const turns = [];
  providers.runTurn = async ({ prompt }) => {
    turns.push({ prompt });
    return { text: `\`\`\`json\n${JSON.stringify(answer)}\n\`\`\``, costUsd: 0, usage: {} };
  };
  return turns;
}
const modelAnswer = (extra = {}) => ({ summary: 'The plan.', groups: [], conflicts: [], enrich: [], ...extra });
const askOptions = (t) => ({
  backlogDir: tmp(t), runsDir: tmp(t), folder: tmp(t), projectId: 'demo', data: { projectId: 'demo', issues: ISSUES }, activeRuns: [], runs: [], workflows: [FEATURE],
  skillsDirs: [path.join(ROOT, 'skills')], resolveCommand: () => 'claude', agent: { model: 'claude-opus-5-5', effort: 'high' }, mock: false,
  question: 'Analyze the backlog', mode: 'plan',
});

test('#133 fixture: feature.yaml declares no_tests as an enum of continue and ask', () => {
  assert.deepEqual(FEATURE.inputs.no_tests.enum, ['continue', 'ask']);
});

test('#133 a group input whose value is outside its enum (no_tests: true) is not copied to the group', () => {
  assert.equal('no_tests' in (normalized(group({ inputs: { no_tests: true } })).inputs || {}), false);
});

test('#133 the dropped enum value is named in the group\'s warnings, with the allowed values', () => {
  const out = normalized(group({ inputs: { no_tests: true } }));
  assert.ok(warningsOf(out).some((w) => w.includes('no_tests') && w.includes('continue') && w.includes('ask')), `warnings: ${JSON.stringify(out.warnings)}`);
});

test('#133 an input the group\'s workflow does not declare is not copied to the group', () => {
  assert.equal('not_an_input' in (normalized(group({ inputs: { not_an_input: 'x' } })).inputs || {}), false);
});

test('#133 the dropped undeclared input is named in the group\'s warnings', () => {
  const out = normalized(group({ inputs: { not_an_input: 'x' } }));
  assert.ok(warningsOf(out).some((w) => w.includes('not_an_input')), `warnings: ${JSON.stringify(out.warnings)}`);
});

// #573: ask became no_tests' default (a value equal to the default is not copied), so the kept value is continue
test('#133 a valid enum value (no_tests: continue) is kept, with no warning about it', () => {
  const out = normalized(group({ inputs: { no_tests: 'continue' } }));
  assert.deepEqual([out.inputs?.no_tests, warningsOf(out).some((w) => w.includes('no_tests'))], ['continue', false]);
});

test('#133 an old mode: validated on feature.yaml reaches the group as validation: validated, with no warning', () => {
  const out = normalized(group({ inputs: { mode: 'validated' } }));
  assert.deepEqual([out.inputs?.validation, out.inputs?.mode, warningsOf(out).some((w) => w.includes('mode'))], ['validated', undefined, false]);
});

test('#133 ask: the model\'s group with no_tests: true reaches the plan without that input', async (t) => {
  stubModel(t, modelAnswer({ groups: [group({ inputs: { no_tests: true, unit_tests: 'off' } })] }));
  const out = await productOwner.ask(askOptions(t));
  assert.deepEqual({ ...out.message.answer.groups[0].inputs }, { unit_tests: 'off' });
});

test('#133 the plan\'s prompt lists the allowed values of no_tests next to it', async (t) => {
  const turns = stubModel(t, modelAnswer());
  await productOwner.ask(askOptions(t));
  assert.match(turns[0].prompt, /\bno_tests\b[^\n]*\bcontinue\b[^\n]*\bask\b/);
});
