// Run overview measures the same recorded visits, tokens and money as the session panel.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const SessionCost = require('@craftorio/shared/session-cost.js');
const { withI18n } = require('@craftorio/shared/test/i18n-sandbox.js');
const { esc, agentLabel, findEl } = require('@craftorio/ui-kit/test/page-pieces');

function overview() {
  const sandbox = withI18n({
    PageBoot: { register() {} }, Actions: { register() {} }, document: { addEventListener() {} },
    window: { Icons: { icon: () => '' }, Providers: require('@craftorio/shared/providers') }, state: { usage: { prices: {} } }, SessionCost, esc, agentLabel,
    fmtDur: (ms) => ms + 'ms',
    fmtNum: (n) => sandbox.I18n.formatNumber(n), fmtUsd: (n) => sandbox.I18n.formatCost(n),
  });
  sandbox.window.RunChatModel = require('../../views/runchat/run-chat-model');
  vm.runInNewContext(fs.readFileSync(require.resolve('@craftorio/ui-kit/run-list.js'), 'utf8'), sandbox);
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../views/run/run-metrics.js'), 'utf8'), sandbox);
  return sandbox.window.RunMetrics;
}
const value = (html, field) => findEl(html, (el) => el.attrs['data-testid'] === 'run-overview-' + field)?.inner;
const unpriced = {
  agent: 'reviewer', provider: 'codex', model: 'unpriced-test-model', cost_estimate: { source: 'unknown' },
  tokens: { input: 900, output: 400, reasoning: 250, cache_read: 7800, cache_write: 0 },
};
const priced = {
  agent: 'developer', provider: 'claude', model: 'custom-model', cost_usd: 0.75,
  tokens: { input: 500, output: 200, cache_read: 100, cache_write: 200 },
};

test('Overview totals exclude cached and duplicate reasoning tokens while exposing both cache counters', () => {
  const metrics = overview();
  const run = { id: 'example', startedAt: 1000, finishedAt: 4200, sessions: new Map([
    ['orchestrator', { provider: 'engine' }], ['r1', unpriced], ['d1', priced], ['d2', priced],
  ]) };
  const html = metrics.summary(run);
  assert.equal(value(html, 'duration'), '3.2s');
  assert.equal(value(html, 'tokens'), '2,700');
  assert.match(html, /class="ro-metrics-map"/);
  assert.equal(value(html, 'cache-read'), '8,000');
  assert.equal(value(html, 'cache-write'), '400');
  assert.match(value(html, 'cost'), /\$1\.50.*partial/);

  const ranking = metrics.agents(run);
  // Stylesheets are global. Roadmap items own .rm-summary and all rm- classes.
  const css = fs.readFileSync(path.join(__dirname, '../../views/run/run-metrics.css'), 'utf8');
  assert.doesNotMatch(css, /\.rm-/);
  assert.doesNotMatch(html + ranking, /class="[^"]*\brm-/);
  assert.ok(ranking.indexOf('1,400') < ranking.indexOf('1,300'));
  assert.match(ranking, /Codex .*unknown/);
  assert.equal(ranking.match(/>custom-model<\/small>/g).length, 1);
  assert.match(html, /Cache writes \(partial\)/);
});

test('An unpriced or not-yet-started run never looks free and session metadata is escaped', () => {
  const metrics = overview();
  for (const sessions of [[], [{ ...unpriced, model: '<img src=x>' }]]) {
    const run = { id: 'test', sessions };
    assert.match(value(metrics.summary(run), 'cost'), /unknown/);
    const finished = metrics.summary({ ...run, finishedAt: 4200, status: 'success' });
    assert.match(value(finished, 'cost'), sessions.length ? /unknown/ : /\$0\.00/);
    if (sessions.length) assert.equal(value(metrics.summary(run), 'cache-write'), 'Not reported');
    assert.doesNotMatch(metrics.agents(run), /\$0\.00|<img|NaN/);
  }
});

test('Overview counts every visit and retains the expanded token details on redraw for this run only', () => {
  const metrics = overview();
  const run = { id: 'test', steps: [{ type: 'agent' }, { type: 'agent' }, { type: 'human_approval' }, { type: 'human_edit' }, { type: 'pr_monitor' }, { type: 'suite' }] };
  const html = metrics.summary(run);
  assert.match(html, /6 steps/);
  assert.match(html, /Human <b>3<\/b>/);
  assert.match(html, /Deterministic <b>1<\/b>/);
  assert.match(html, /AI <b>2<\/b>/);
  const toggle = { getAttribute: () => 'false', setAttribute() {} };
  const cache = { hidden: true };
  metrics.bind({ querySelector: (q) => q.includes('token-details') ? toggle : q.includes('cache') ? cache : null }, run, {});
  toggle.onclick();
  assert.equal(cache.hidden, false);
  assert.match(metrics.summary(run), /aria-expanded="true"/);
  assert.match(metrics.summary({ ...run, id: 'next' }), /aria-expanded="false"/);
});
