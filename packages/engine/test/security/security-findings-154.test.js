// #154: the Security tab's parsers, merge and issue text, on recorded outputs (security-demo.js: each tool's
// own format): npm audit, OSV-Scanner, gitleaks and GitHub's alerts become the same raw finding; the same
// vulnerability from three tools is one finding naming the three; a finding no tool reports any more is fixed and
// comes back when reported again; the first run's findings are new and the next run's known; an accepted risk
// ends at its date or when the severity rises; a filed finding is fixed once its issue is done, unless a later
// run reports it again; findings one upgrade fixes share a group and an issue whose text names the upgrade; a
// secret's value is never copied from an alert.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { demoOutputs } = require('../../domains/security/security-demo');
const findings = require('../../domains/security/security-findings');
const issues = require('../../domains/security/security-issue');
const parsers = require('../../domains/security/security-parsers');

const demo = demoOutputs();
const alertsOf = (a) => [...parsers.parseDependabot(a.dependabot), ...parsers.parseCodeScanning(a.codeScanning), ...parsers.parseSecretScanning(a.secretScanning)];
const RAWS = {
  'npm-audit': () => parsers.parseNpmAudit(demo.npmAudit, demo.npmLock),
  'osv-scanner': () => parsers.parseOsv(demo.osv),
  gitleaks: () => parsers.parseGitleaks(demo.gitleaks),
  'platform-alerts': () => alertsOf(demo.alerts),
};
const at = (day) => new Date(`2026-11-${String(day).padStart(2, '0')}T09:00:00Z`);

// every tool run once under one stamp
function fullRun(state = findings.emptyState(), stamp = 'run-1', now = at(1), raws = RAWS) {
  for (const [toolId, read] of Object.entries(raws)) findings.applyRun(state, { toolId, raws: read(), runStamp: stamp, now });
  return state;
}
const byPackage = (list, name, id) => list.find((f) => f.package === name && (!id || f.ids.includes(id)));

test('npm audit: an advisory per `via`, the version from the lock file, the fixed version from the range, the path through the parent', () => {
  const raws = RAWS['npm-audit']();
  assert.equal(raws.length, 4);
  const minimist = byPackage(raws, 'minimist');
  assert.deepEqual(
    { severity: minimist.severity, cvss: minimist.cvss, version: minimist.version, fixedIn: minimist.fixedIn, major: minimist.major, path: minimist.path, ids: minimist.ids },
    { severity: 'critical', cvss: 9.8, version: '1.2.5', fixedIn: '1.2.6', major: false, path: ['mkdirp', 'minimist'], ids: ['GHSA-XVCH-5GV4-984H'] },
  );
  assert.equal(byPackage(raws, 'lodash', 'GHSA-29MW-WPGM-HMR9').severity, 'medium', 'moderate is medium');
});

test('npm audit: the older advisories report (npm 6, pnpm) and a report that is not one', () => {
  const [f] = parsers.parseNpmAudit({ advisories: { 1: { module_name: 'lodash', severity: 'high', title: 'Command Injection', url: 'https://github.com/advisories/GHSA-35jh-r3h4-6jhm', cves: ['CVE-2021-23337'], patched_versions: '>=4.17.21', findings: [{ version: '4.17.20', paths: ['express>lodash'] }] } } });
  assert.deepEqual({ package: f.package, version: f.version, fixedIn: f.fixedIn, path: f.path, ids: f.ids.sort() }, { package: 'lodash', version: '4.17.20', fixedIn: '4.17.21', path: ['express', 'lodash'], ids: ['CVE-2021-23337', 'GHSA-35JH-R3H4-6JHM'] });
  assert.throws(() => parsers.parseNpmAudit({ error: { summary: 'ENOLOCK' } }), /ENOLOCK/);
});

test('OSV-Scanner: severity, CVSS, the aliases as ids and the lowest fixed version above the installed one', () => {
  const raws = RAWS['osv-scanner']();
  assert.equal(raws.length, 5);
  const cookie = byPackage(raws, 'cookie');
  assert.deepEqual({ severity: cookie.severity, cvss: cookie.cvss, fixedIn: cookie.fixedIn, major: cookie.major }, { severity: 'low', cvss: null, fixedIn: '0.7.0', major: true });
  assert.deepEqual(byPackage(raws, 'axios').ids.sort(), ['CVE-2021-3749', 'GHSA-CPH5-M8F7-6C5X']);
  assert.throws(() => parsers.parseOsv({}), /report/);
});

test('a secret scanning alert never carries its secret', () => {
  const [f] = parsers.parseSecretScanning([{ number: 2, state: 'open', secret_type: 'stripe_api_key', secret: 'sk_live_NEVER', html_url: 'https://github.com/a/b/security/secret-scanning/2' }]);
  assert.ok(!JSON.stringify(f).includes('NEVER'));
  assert.deepEqual(f.ids, ['ALERT-2']);
});

test('the same vulnerability from three tools is one finding; the secret from gitleaks and the alert is one', () => {
  const { findings: list, counts } = findings.view(fullRun(), { now: at(1) });
  assert.equal(list.length, 7);
  assert.deepEqual(byPackage(list, 'minimist').tools, ['npm-audit', 'osv-scanner', 'platform-alerts']);
  assert.deepEqual(byPackage(list, 'cookie').tools, ['osv-scanner']);
  const secret = list.find((f) => f.kind === 'secret');
  assert.deepEqual(secret.tools, ['gitleaks', 'platform-alerts']);
  assert.equal(secret.rule, 'stripe-access-token');
  assert.deepEqual(counts.severity, { critical: 1, high: 3, medium: 2, low: 1 });
  assert.deepEqual({ open: counts.open, new: counts.new, worst: counts.worst }, { open: 7, new: 7, worst: 'critical' });
  assert.deepEqual(list.map((f) => f.severity), ['critical', 'high', 'high', 'high', 'medium', 'medium', 'low'], 'sorted by severity');
});

test('new in the last run, known in the next; fixed when no tool reports it, back when one does', () => {
  const state = fullRun();
  const withoutAxios = { ...RAWS, 'npm-audit': () => RAWS['npm-audit']().filter((r) => r.package !== 'axios') };
  fullRun(state, 'run-2', at(2), withoutAxios);
  let v = findings.view(state, { now: at(2) });
  assert.equal(v.counts.new, 0);
  assert.equal(byPackage(v.findings, 'axios').state, 'known', 'OSV still reports it');
  assert.deepEqual(byPackage(v.findings, 'axios').tools, ['osv-scanner']);
  const noAxios = { ...withoutAxios, 'osv-scanner': () => RAWS['osv-scanner']().filter((r) => r.package !== 'axios') };
  fullRun(state, 'run-3', at(3), noAxios);
  v = findings.view(state, { now: at(3) });
  assert.equal(byPackage(v.findings, 'axios').state, 'fixed');
  assert.deepEqual({ open: v.counts.open, fixed: v.counts.fixed, fixedRecently: v.counts.fixedRecently }, { open: 6, fixed: 1, fixedRecently: 1 });
  fullRun(state, 'run-4', at(4));
  assert.equal(byPackage(findings.view(state, { now: at(4) }).findings, 'axios').state, 'known', 'reported again');
});

test('an accepted risk needs a reason and a future date, ends at its date, and ends when the severity rises', () => {
  const state = fullRun();
  const cookie = byPackage(findings.view(state).findings, 'cookie');
  assert.throws(() => findings.acceptRisk(state, cookie.id, { reason: ' ', until: at(20), now: at(1) }), /why/);
  assert.throws(() => findings.acceptRisk(state, cookie.id, { reason: 'fixed names', until: at(1), now: at(1) }), /future/);
  findings.acceptRisk(state, cookie.id, { reason: 'fixed names', until: at(20), now: at(1) });
  let v = findings.view(state, { now: at(2) });
  assert.equal(byPackage(v.findings, 'cookie').state, 'accepted');
  assert.deepEqual({ open: v.counts.open, accepted: v.counts.accepted, low: v.counts.severity.low }, { open: 6, accepted: 1, low: 0 }, 'kept out of the counts');
  v = findings.view(state, { now: at(21) });
  assert.equal(byPackage(v.findings, 'cookie').state, 'new');
  assert.equal(byPackage(v.findings, 'cookie').acceptedExpired, true);
  const worse = { ...RAWS, 'osv-scanner': () => RAWS['osv-scanner']().map((r) => (r.package === 'cookie' ? { ...r, severity: 'high' } : r)) };
  fullRun(state, 'run-2', at(3), worse);
  assert.equal(byPackage(findings.view(state, { now: at(3) }).findings, 'cookie').state, 'known', 'the severity rose above the accepted one');
  findings.acceptRisk(state, cookie.id, { reason: 'again', until: at(20), now: at(3) });
  findings.reopen(state, cookie.id);
  assert.equal(byPackage(findings.view(state, { now: at(3) }).findings, 'cookie').state, 'known');
});

test('a filed finding is fixed once its issue is done, unless a later run reports it again', () => {
  const state = fullRun();
  const lodash = findings.view(state).findings.filter((f) => f.package === 'lodash');
  findings.setFiled(state, lodash.map((f) => f.id), { issue: 213, issueUrl: 'https://github.com/acme/demo-app/issues/213', now: at(1) });
  assert.equal(findings.noteDone(state, () => false, at(2)), false);
  assert.equal(findings.view(state, { now: at(2) }).counts.filed, 2);
  assert.equal(findings.noteDone(state, (filed) => filed.issue === 213, at(3)), true);
  let v = findings.view(state, { now: at(3) });
  assert.deepEqual(v.findings.filter((f) => f.package === 'lodash').map((f) => f.state), ['fixed', 'fixed']);
  fullRun(state, 'run-2', at(4));
  v = findings.view(state, { now: at(4) });
  assert.deepEqual(v.findings.filter((f) => f.package === 'lodash').map((f) => f.state), ['known', 'known'], 'still reported after the merge');
});

test('findings one upgrade fixes share a group; their issue names the upgrade, the ids, the path and the tools', () => {
  const list = findings.view(fullRun()).findings;
  const lodash = list.filter((f) => f.package === 'lodash');
  assert.equal(lodash.length, 2);
  assert.equal(lodash[0].group, lodash[1].group);
  assert.notEqual(lodash[0].group, byPackage(list, 'axios').group);
  const issue = issues.issueOf(lodash);
  assert.equal(issue.title, 'Security: upgrade lodash 4.17.20 → 4.17.21 (CVE-2021-23337, CVE-2020-28500)');
  assert.match(issue.text, /Upgrade `lodash` 4\.17\.20 → 4\.17\.21, no major upgrade\./);
  assert.match(issue.text, /npm audit, OSV-Scanner, the platform's alerts/);
  assert.match(issue.text, /## Dependency path\n\n- lodash/);
  assert.equal(issue.label.name, 'security');
  const minimist = issues.issueOf([byPackage(list, 'minimist')]);
  assert.match(minimist.text, /it comes through `mkdirp`/);
  const cookie = issues.issueOf([byPackage(list, 'cookie')]);
  assert.match(cookie.text, /major upgrade: follow the dependency policy/);
});

test('a secret\'s issue names its place and never a value', () => {
  const secret = findings.view(fullRun()).findings.find((f) => f.kind === 'secret');
  const issue = issues.issueOf([secret]);
  assert.equal(issue.title, 'Security: stripe-access-token in config/payments.js');
  assert.match(issue.text, /`config\/payments\.js:14`, commit `3f9c2ab41d07`/);
  assert.match(issue.text, /Never copy the value/);
  assert.deepEqual(issue.files, ['config/payments.js']);
});

test('the store: written and read back, a fixed finding leaves after 90 days, a broken file reads as empty', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'security154-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  const state = fullRun();
  fullRun(state, 'run-2', at(2), { ...RAWS, 'osv-scanner': () => RAWS['osv-scanner']().filter((r) => r.package !== 'cookie') });
  findings.writeState(root, 'demo', state, at(2));
  assert.equal(Object.keys(findings.readState(root, 'demo').findings).length, 7);
  findings.writeState(root, 'demo', state, new Date('2027-03-15T00:00:00Z'));
  assert.equal(Object.keys(findings.readState(root, 'demo').findings).length, 6);
  fs.writeFileSync(path.join(root, 'demo', 'findings.json'), '{');
  assert.deepEqual(findings.readState(root, 'demo'), findings.emptyState());
});

test('a failed tool keeps its earlier findings and records the error', () => {
  const state = fullRun();
  findings.applyFailure(state, { toolId: 'osv-scanner', error: 'exit code 127', now: at(2) });
  assert.equal(state.tools['osv-scanner'].status, 'failed');
  assert.equal(findings.view(state, { now: at(2) }).counts.open, 7);
});

test('#597 the tab lists the most severe first, then the highest CVSS (the order the grades name)', () => {
  const state = findings.emptyState();
  state.lastRun = 'run-1';
  const f = (id, severity, cvss) => ({ id, kind: 'dependency', severity, cvss, package: id, ids: [], tools: [], firstRun: 'run-1' });
  state.findings = { a: f('a', 'high', 7.1), b: f('b', 'high', 8.8), c: f('c', 'critical', null), d: f('d', 'low', 9.9) };
  assert.deepEqual(findings.view(state, { now: at(2) }).findings.map((x) => x.id), ['c', 'b', 'a', 'd']);
});
