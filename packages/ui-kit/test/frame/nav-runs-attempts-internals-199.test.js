// packages/ui-kit/run-meta.js renderNavRuns (#199), review findings: the attempts are grouped over
// every run the window knows, so a Retry that ended with success (it leaves the list) still hides
// the failed run it replaced; and the folded list opens when the open run is one of its attempts.
// Harness: the same extraction as renderer-nav-runs-attempts-199.test.js, reduced to what these need.
const test = require('node:test');
const assert = require('node:assert/strict');
const { withRegistries } = require('../page-registries');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { withI18n } = require('@craftorio/shared/test/i18n-sandbox.js');

const src = ['dom.js', 'page-state.js', 'view-registry.js', 'app.js', 'run-meta.js'].map((f) => fs.readFileSync(path.join(__dirname, '..', '..', f), 'utf8')).join('\n');
const take = (re) => { const m = re.exec(src); assert.ok(m, `${re} not found`); return m[0]; };

function load() {
  const body = [
    /const \$ = \(sel\) => document\.querySelector\(sel\);/, /const esc = \(s\) => [^\n]+/, /const issuesOfRun = [^\n]+/,
    /const issueRefs = [^\n]+/, /const runMetaOf = [^\n]+/, /const runTitle = [^\n]+/, /const runPr = [^\n]+/,
    /const runLabel = \(r\) => \{[\s\S]*?\n\};/, /const prAsked = [^\n]+/, /function askPrStates\(list\) \{[\s\S]*?\n\}/,
    /const prBadge = [^\n]+/, /const runSessionStatus = [^\n]+/, /const statusLabel = [^\n]+/, /const pendingGates = [^\n]+/,
    /const navRunIsDoc = [^\n]+/, /const navRunsList = [^\n]+/, /function navRunState\(list\) \{[\s\S]*?\n\}/, /function renderNavRuns\(\) \{[\s\S]*?\n\}/,
    /^function fmtRelative\([^\n]*\{[\s\S]*?\n\}/m,
  ].map(take).join('\n');
  const badge = () => { const c = new Set(); return { textContent: '', title: '', classList: { toggle: (k, f) => (f ? c.add(k) : c.delete(k)), contains: (k) => c.has(k) } }; };
  const box = { ...badge(), dataset: {}, innerHTML: '', querySelectorAll: () => [] };
  const els = { '#nav-run-gates': badge(), '#nav-run': { className: '', title: '' }, '#nav-run-count': badge(), '#nav-runs': box };
  const state = { runs: new Map(), runId: null, runMeta: new Map(), run: null, view: 'dashboard', projects: [] };
  const RunAttempts = require('@craftorio/shared/run-attempts.js');
  const sandbox = {
    state, api: {}, RunAttempts, window: { RunAttempts }, RunBadges: require('../../run-badges'), StatusPill: require('../../status-pill.js'),
    TimeZone: { current: () => 'UTC' }, uiLocale: () => 'en', selectRun() {}, openGateOf() {},
    document: { querySelector: (sel) => els[sel] || null },
  };
  withRegistries(sandbox); // scripts register into PageBoot and Actions at load (#245)
  vm.createContext(withI18n(sandbox));
  vm.runInContext(`${body}\nthis.renderNavRuns = renderNavRuns;`, sandbox);
  return { renderNavRuns: sandbox.renderNavRuns, state, box, item: els['#nav-run'] };
}

const T0 = Date.parse('2026-11-30T16:42:49Z');
const run = (id, o) => ({ run: { id, workflow: 'security.yaml', projectId: 'ai-memory', issues: [{ number: 2405 }], startedAt: T0, ...o }, approvals: new Map(), steps: new Map() });

test('#199 a Retry that ended with success still hides the failed run it replaced', () => {
  const { renderNavRuns, state, box, item } = load();
  state.runs.set('a', run('a', { status: 'failed', error: 'push preflight' }));
  state.runs.set('b', run('b', { status: 'success', startedAt: T0 + 60000, retryOf: 'a' }));
  renderNavRuns();
  assert.doesNotMatch(box.innerHTML, /data-run="a"/, 'the replaced run is not a card of its own');
  assert.doesNotMatch(item.className, /st-failed/, 'the Run item is not red for a run a Retry replaced');
});

test('#199 the same, by hand (no retryOf): the success hides the failure of the same item', () => {
  const { renderNavRuns, state, box } = load();
  state.runs.set('a', run('a', { status: 'failed' }));
  state.runs.set('b', run('b', { status: 'success', startedAt: T0 + 60000 }));
  renderNavRuns();
  assert.equal(box.innerHTML, '');
});

// runInfo (app.js) builds state.runs' run from workflow.started / runs:active: it keeps the run a
// roadmap Retry replaced when the source names it (camelCase or the event's snake_case), else null
function runInfoOf(x) {
  const sandbox = { state: { projects: [{ id: 'ai-memory', name: 'AI Memory', folder: '/p' }] }, ChainModel: require('@craftorio/shared/chain-model') };
  withRegistries(sandbox); // scripts register into PageBoot and Actions at load (#245)
  vm.createContext(sandbox);
  vm.runInContext(`${take(/const issuesOfRun = [^\n]+/)}\n${take(/function runInfo\(x\) \{[\s\S]*?\n\}/)}\nthis.out = runInfo(${JSON.stringify(x)});`, sandbox);
  return sandbox.out.retryOf;
}

test('#199 runInfo keeps retryOf from runs:active (retryOf) and workflow.started (retry_of), null without one', () => {
  assert.equal(runInfoOf({ runId: 'b', workflow: 'security.yaml', project_id: 'ai-memory', retryOf: 'a' }), 'a');
  assert.equal(runInfoOf({ run_id: 'b', workflow: 'security.yaml', project_id: 'ai-memory', retry_of: 'a' }), 'a');
  assert.equal(runInfoOf({ run_id: 'b', workflow: 'security.yaml', project_id: 'ai-memory' }), null);
});

test('#199 a Retry that failed too keeps one card: the latest failure, attempt 2, the Run item red once', () => {
  const { renderNavRuns, state, box, item } = load();
  state.runs.set('a', run('a', { status: 'failed' }));
  state.runs.set('b', run('b', { status: 'failed', startedAt: T0 + 60000, retryOf: 'a' }));
  renderNavRuns();
  assert.equal((box.innerHTML.match(/class="nav-run-item[\s"]/g) || []).length, 1);
  assert.match(box.innerHTML, /class="nav-run-item st-failed[\s"][^>]*data-run="b"/);
  assert.match(item.title, /^1 run failed/);
});

test('#199 the open run is a folded attempt: its folded list is drawn open', () => {
  const { renderNavRuns, state, box } = load();
  state.runs.set('a', run('a', { status: 'failed' }));
  state.runs.set('b', run('b', { status: 'running', startedAt: T0 + 60000, retryOf: 'a' }));
  renderNavRuns();
  assert.match(box.innerHTML, /<details class="nav-run-attempts" data-attempts="b">/, 'closed when the open run is not in it');
  state.runId = 'a';
  renderNavRuns();
  assert.match(box.innerHTML, /<details class="nav-run-attempts" data-attempts="b" open>/);
});
