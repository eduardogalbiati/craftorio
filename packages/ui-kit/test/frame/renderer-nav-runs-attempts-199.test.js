// packages/ui-kit/app.js (#199): the sidebar's run list (#nav-runs, renderNavRuns) draws one card
// per item: a run a Retry replaced (a roadmap Retry, `retryOf`, or a Retry by hand of the same
// issues and workflow) is folded under the latest attempt, whose card says "attempt N" and its
// state; the folded attempts stay reachable and each opens its run. The grouping rule itself is
// packages/shared/run-attempts.js (window.RunAttempts, test: packages/shared/test/run-attempts-199.test.js).
//
// Same harness as renderer-nav-runs.test.js: the painting helpers are pulled out of the source and
// run in a vm sandbox with a minimal fake DOM. Besides the helpers that file extracts, this one
// also takes, when present, any top-level `navRun*` / `navAttempt*` helper and fmtRelative/timeOf/
// dateOf, so renderNavRuns may call them; window.RunAttempts is in the sandbox.
//
// Markup contract (acceptance, written before the code):
//   - a card: `class="nav-run-item ..."` with `data-run="<latest attempt's id>"`;
//   - its attempt chip, only from attempt 2: an element with `data-testid="nav-run-attempt"`
//     reading "attempt N" (pt-BR "tentativa N");
//   - each earlier attempt, inside the card's folded list: an element with class `nav-run-attempt`
//     and `data-run="<its id>"`, showing its state and why it failed (run.error);
//   - a click on an earlier attempt opens that run (selectRun(id)).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { withI18n } = require('@craftorio/shared/test/i18n-sandbox.js');
const RunBadges = require('../../run-badges');

const src = ['dom.js', 'page-state.js', 'view-registry.js', 'app.js', 'run-meta.js'].map((f) => fs.readFileSync(path.join(__dirname, '..', '..', f), 'utf8')).join('\n');

function extract(name, re) {
  const m = re.exec(src);
  assert.ok(m, `${name} not found in app.js or run-meta.js: the source moved`);
  return m[0];
}

// top-level helpers renderNavRuns may grow (one-line consts and functions), taken when present
function optionalHelpers(taken) {
  const out = [];
  const fnRe = /^(?:async )?function ((?:navRun|navAttempt)\w*|fmtRelative)\([^\n]*\{[\s\S]*?\n\}/gm;
  const constRe = /^const ((?:navRun|navAttempt)\w*|timeOf|dateOf) = [^\n]+/gm;
  for (const re of [fnRe, constRe]) {
    let m;
    while ((m = re.exec(src))) if (!taken.has(m[1])) { taken.add(m[1]); out.push(m[0]); }
  }
  return out;
}

// RunAttempts: the shared module the change adds; missing before it (the tests then fail on the markup)
function runAttempts() {
  try { return require('@craftorio/shared/run-attempts.js'); } catch { return undefined; }
}

function fakeBadge() {
  const classes = new Set();
  return {
    classList: { toggle: (c, force) => (force ? classes.add(c) : classes.delete(c)), contains: (c) => classes.has(c) },
    textContent: '',
    title: '',
  };
}

// The elements of the rendered markup that carry data-run, as plain objects a click handler can be
// set on: querySelectorAll matches `[data-run]`, `[data-...]` attributes and `.class` selectors.
function elementsOf(html) {
  const els = [];
  const tagRe = /<([a-z]+)\b([^>]*)>/gi;
  let m;
  while ((m = tagRe.exec(html))) {
    const attrs = m[2];
    const attr = (n) => { const a = new RegExp(`\\s${n}="([^"]*)"`).exec(attrs); return a ? a[1] : undefined; };
    if (attr('data-run') === undefined) continue;
    const dataset = {};
    for (const d of attrs.matchAll(/\sdata-([a-z-]+)="([^"]*)"/g)) dataset[d[1].replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = d[2];
    const classes = (attr('class') || '').split(/\s+/).filter(Boolean);
    els.push({ tag: m[1].toLowerCase(), dataset, classes, onclick: null, listeners: [], addEventListener(type, fn) { this.listeners.push([type, fn]); }, closest: () => null });
  }
  return els;
}
function matches(el, sel) {
  return sel.split(',').map((s) => s.trim()).some((s) => {
    const cls = [...s.matchAll(/\.([\w-]+)/g)].map((x) => x[1]);
    const attrs = [...s.matchAll(/\[data-([\w-]+)(?:="([^"]*)")?\]/g)];
    if (!cls.length && !attrs.length) return true;
    return cls.every((c) => el.classes.includes(c)) && attrs.every(([, n, v]) => {
      const key = n.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      return v === undefined ? el.dataset[key] !== undefined : el.dataset[key] === v;
    });
  });
}

function fakeRunsBox() {
  let html = '';
  let els = [];
  const classes = new Set();
  return {
    dataset: {},
    classList: { toggle: (c, force) => (force ? classes.add(c) : classes.delete(c)), contains: (c) => classes.has(c) },
    get innerHTML() { return html; },
    set innerHTML(v) { html = v; els = elementsOf(v); },
    querySelectorAll: (sel) => els.filter((e) => matches(e, sel)),
    querySelector: (sel) => els.find((e) => matches(e, sel)) || null,
    addEventListener() {},
    get els() { return els; },
  };
}

function load() {
  const names = ['$', 'esc', 'issuesOfRun', 'issueRefs', 'runMetaOf', 'runTitle', 'runPr', 'runLabel', 'prAsked', 'askPrStates', 'prBadge', 'runSessionStatus', 'statusLabel', 'pendingGates', 'navRunIsDoc', 'navRunsList', 'navRunState', 'renderNavRuns'];
  const body = [
    extract('$', /const \$ = \(sel\) => document\.querySelector\(sel\);/),
    extract('esc', /const esc = \(s\) => [^\n]+/),
    extract('issuesOfRun', /const issuesOfRun = [^\n]+/),
    extract('issueRefs', /const issueRefs = [^\n]+/),
    extract('runMetaOf', /const runMetaOf = [^\n]+/),
    extract('runTitle', /const runTitle = [^\n]+/),
    extract('runPr', /const runPr = [^\n]+/),
    extract('runLabel', /const runLabel = \(r\) => \{[\s\S]*?\n\};/),
    extract('prAsked', /const prAsked = [^\n]+/),
    extract('askPrStates', /function askPrStates\(list\) \{[\s\S]*?\n\}/),
    extract('prBadge', /const prBadge = [^\n]+/),
    extract('runSessionStatus', /const runSessionStatus = [^\n]+/),
    extract('statusLabel', /const statusLabel = [^\n]+/),
    extract('pendingGates', /const pendingGates = [^\n]+/),
    extract('navRunIsDoc', /const navRunIsDoc = [^\n]+/),
    extract('navRunsList', /const navRunsList = [^\n]+/),
    extract('navRunState', /function navRunState\(list\) \{[\s\S]*?\n\}/),
    extract('renderNavRuns', /function renderNavRuns\(\) \{[\s\S]*?\n\}/),
    ...optionalHelpers(new Set(names)),
  ].join('\n');

  const gates = fakeBadge();
  const item = { className: '', title: '' };
  const count = fakeBadge();
  const box = fakeRunsBox();
  const opened = [];
  const state = { runs: new Map(), runId: null, runMeta: new Map(), run: null, view: 'dashboard', projects: [] };
  const RunAttempts = runAttempts();
  const sandbox = {
    state,
    api: {},
    RunBadges,
    RunAttempts,
    window: { RunAttempts },
    StatusPill: require('../../status-pill.js'),
    TimeZone: { current: () => 'UTC' },
    uiLocale: () => 'en',
    selectRun: (id) => opened.push(['run', id]),
    openGateOf: (id) => opened.push(['gate', id]),
    document: {
      querySelector: (sel) => ({ '#nav-run-gates': gates, '#nav-run': item, '#nav-run-count': count, '#nav-runs': box }[sel] || null),
    },
  };
  vm.createContext(withI18n(sandbox));
  vm.runInContext(`${body}\nthis.helpers = { navRunsList, navRunState, renderNavRuns };`, sandbox);
  return { ...sandbox.helpers, state, opened, elements: { gates, item, count, box } };
}

const T0 = Date.parse('2026-11-30T16:42:49Z');
const min = (n) => T0 + n * 60000;
function runView(run, { approvals = new Map(), steps = new Map() } = {}) {
  return { run, approvals, steps };
}
function makeRun(overrides = {}) {
  return { id: 'r1', status: 'failed', workflow: 'security.yaml', project: 'AI Memory', projectId: 'ai-memory', issues: [{ number: 2405 }], startedAt: min(0), ...overrides };
}

const cards = (html) => (html.match(/class="nav-run-item[\s"]/g) || []).length;
const cardIds = (html) => Array.from(html.matchAll(/class="nav-run-item[^"]*"[^>]*?data-run="([^"]+)"/g), (m) => m[1]);
const earlierIds = (html) => Array.from(html.matchAll(/<[a-z]+\b[^>]*class="(?:[^"]*\s)?nav-run-attempt(?:\s[^"]*)?"[^>]*>/g), (m) => (/data-run="([^"]+)"/.exec(m[0]) || [])[1]);
const attemptChip = (html) => {
  const m = /data-testid="nav-run-attempt"[^>]*>([^<]*)</.exec(html);
  return m ? m[1].trim() : null;
};

// the evidence of the issue: #2405 failed at its push preflight, Retry started a new run
function retried(state) {
  state.runs.set('20261130-164249-67b378bf', runView(makeRun({ id: '20261130-164249-67b378bf', status: 'failed', startedAt: min(0), error: 'push preflight: the remote refused the token' })));
  state.runs.set('20261130-164607-de19b331', runView(
    makeRun({ id: '20261130-164607-de19b331', status: 'running', startedAt: min(4), retryOf: '20261130-164249-67b378bf' }),
    { steps: new Map([['try_major', { status: 'running' }]]) },
  ));
  state.runMeta.set('20261130-164249-67b378bf', { title: 'Security: upgrade dependencies' });
  state.runMeta.set('20261130-164607-de19b331', { title: 'Security: upgrade dependencies' });
}

test('#199 a roadmap Retry: one card for the item, the new run\'s state and "attempt 2"; the count badge counts cards', () => {
  const { renderNavRuns, state, elements } = load();
  retried(state);
  renderNavRuns();
  const html = elements.box.innerHTML;
  assert.equal(cards(html), 1, 'the failed run is not a card of its own');
  assert.deepEqual(cardIds(html), ['20261130-164607-de19b331']);
  assert.match(html, /class="nav-run-item st-active[\s"][^>]*data-run="20261130-164607-de19b331"/, 'the card shows the latest attempt\'s state');
  assert.match(html, /nav-run-at">try_major</);
  assert.equal(attemptChip(html), 'attempt 2');
  assert.equal(elements.count.classList.contains('hidden'), true, 'one card: no count badge');
  assert.match(elements.item.className, /\bst-active\b/, 'the Run item reads the latest attempt (running), not the folded failure');
});

test('#199 the card folds the earlier attempt: its state and why it failed, nothing deleted', () => {
  const { renderNavRuns, state, elements } = load();
  retried(state);
  renderNavRuns();
  const html = elements.box.innerHTML;
  assert.deepEqual(earlierIds(html), ['20261130-164249-67b378bf']);
  const folded = /<[a-z]+\b[^>]*class="(?:[^"]*\s)?nav-run-attempt(?:\s[^"]*)?"[\s\S]*?<\/(?:button|a|li)>/.exec(html);
  assert.ok(folded, 'the earlier attempt is drawn inside the card');
  assert.match(folded[0], /Failed/);
  assert.match(folded[0], /push preflight: the remote refused the token/);
  assert.equal(state.runs.has('20261130-164249-67b378bf'), true, 'the run itself stays');
});

test('#199 a click on a folded attempt opens that run', () => {
  const { renderNavRuns, state, opened, elements } = load();
  retried(state);
  renderNavRuns();
  const el = elements.box.els.find((e) => e.classes.includes('nav-run-attempt') && e.dataset.run === '20261130-164249-67b378bf');
  assert.ok(el, 'the folded attempt is a clickable element with its data-run');
  const ev = { stopPropagation() {}, preventDefault() {}, target: el, currentTarget: el };
  if (typeof el.onclick === 'function') el.onclick(ev);
  else for (const [type, fn] of el.listeners) if (type === 'click') fn(ev);
  assert.deepEqual(opened.map((x) => x.join(':')), ['run:20261130-164249-67b378bf']);
});

test('#199 pt-BR: the attempt chip reads "tentativa 2"', () => {
  const I18n = require('@craftorio/shared/i18n');
  I18n.setLanguage('pt-BR');
  try {
    const { renderNavRuns, state, elements } = load();
    retried(state);
    renderNavRuns();
    // the issue's "tentativa 2", or the roadmap card's own wording (backlog_roadmap.attempt_n: "2ª tentativa")
    assert.match(attemptChip(elements.box.innerHTML) || '', /^(tentativa 2|2ª tentativa)$/);
  } finally {
    I18n.setLanguage('en');
  }
});

test('#199 a Retry by hand (same issues and workflow, no retryOf) is folded the same way', () => {
  const { renderNavRuns, state, elements } = load();
  state.runs.set('a', runView(makeRun({ id: 'a', status: 'interrupted', startedAt: min(0) })));
  state.runs.set('b', runView(makeRun({ id: 'b', status: 'running', startedAt: min(6) })));
  renderNavRuns();
  const html = elements.box.innerHTML;
  assert.deepEqual(cardIds(html), ['b']);
  assert.deepEqual(earlierIds(html), ['a']);
  assert.equal(attemptChip(html), 'attempt 2');
});

test('#199 three attempts: "attempt 3", like the roadmap card of an item with runs [a, b, c]', () => {
  const { renderNavRuns, state, elements } = load();
  state.runs.set('a', runView(makeRun({ id: 'a', status: 'failed', startedAt: min(0) })));
  state.runs.set('b', runView(makeRun({ id: 'b', status: 'failed', startedAt: min(3), retryOf: 'a' })));
  state.runs.set('c', runView(makeRun({ id: 'c', status: 'running', startedAt: min(7), retryOf: 'b' })));
  renderNavRuns();
  const html = elements.box.innerHTML;
  assert.deepEqual(cardIds(html), ['c']);
  assert.equal(attemptChip(html), 'attempt 3');
  assert.deepEqual(earlierIds(html), ['b', 'a'], 'newest first');
});

test('#199 unrelated runs of the same issue stay two cards, with no attempt chip', () => {
  const { renderNavRuns, state, elements } = load();
  state.runs.set('a', runView(makeRun({ id: 'a', status: 'failed', startedAt: min(0), workflow: 'security.yaml' })));
  state.runs.set('b', runView(makeRun({ id: 'b', status: 'running', startedAt: min(4), workflow: 'feature.yaml' })));
  renderNavRuns();
  const html = elements.box.innerHTML;
  assert.deepEqual(cardIds(html), ['a', 'b']);
  assert.equal(attemptChip(html), null);
  assert.deepEqual(earlierIds(html), []);
  assert.equal(elements.count.textContent, '2');
});

test('#199 a failed run with no newer attempt stays listed as today: its own card, no attempt chip, no folded list', () => {
  const { renderNavRuns, state, elements } = load();
  state.runs.set('a', runView(makeRun({ id: 'a', status: 'failed' })));
  renderNavRuns();
  const html = elements.box.innerHTML;
  assert.match(html, /class="nav-run-item st-failed[\s"][^>]*data-run="a"/);
  assert.match(html, /nav-run-at">Failed</);
  assert.equal(attemptChip(html), null);
  assert.deepEqual(earlierIds(html), []);
});

test('#199 a run waiting at a gate is never folded, even when a later run retries it', () => {
  const { renderNavRuns, state, elements } = load();
  state.runs.set('a', runView(
    makeRun({ id: 'a', status: 'running', startedAt: min(0) }),
    { approvals: new Map([['g1', { run_id: 'a', approval_id: 'g1', step_id: 'review' }]]) },
  ));
  state.runs.set('b', runView(makeRun({ id: 'b', status: 'running', startedAt: min(4), retryOf: 'a' })));
  renderNavRuns();
  const html = elements.box.innerHTML;
  assert.deepEqual(cardIds(html), ['a', 'b'], 'the gate keeps its own card');
  assert.match(html, /data-run="a"[^>]*data-gate="1"/);
  assert.deepEqual(earlierIds(html), []);
});
