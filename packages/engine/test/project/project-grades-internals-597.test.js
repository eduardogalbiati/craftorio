// #597 review round 1: the project panel's grades in detail (domains/project/project-grades.js): paused tools, the
// shared store reader, the safe suggestion, the secret with no file, a malicious package, a missing test count and
// the interface language.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { gradeProject, readProjectGrades } = require('../../domains/project/project-grades');
const { securityRoot, writeSecurityStore } = require('../../domains/security-store/security-store');

const NOW = new Date('2026-12-10T12:00:00.000Z');
const RUN = '2026-12-10T08:00:00.000Z';
const REAL = { CRAFTORIO_SIMULATION_ONLY: '' };

const store = (findings) => ({
  version: 1,
  lastRun: RUN,
  tools: {},
  findings: Object.fromEntries(findings.map((f, i) => [f.id || `f${i}`, { id: `f${i}`, firstRun: RUN, ...f }])),
});
const box = (result, key) => result.boxes.find((b) => b.key === key);
const grade = (facts, options = {}) => gradeProject({ quality: null, tests: null, probe: null, activity: null, ...facts }, { now: NOW, ...options });

test('#597 a finding only paused tools report is not counted, as the Security tab hides it', () => {
  const security = store([{ kind: 'code', severity: 'high', file: 'src/a.js', tools: ['semgrep'] }]);
  assert.equal(box(grade({ security }, { env: REAL }), 'security').grade, 'A');
  assert.equal(box(grade({ security }, { env: { CRAFTORIO_SIMULATION_ONLY: '1' } }), 'security').grade, 'C', 'a simulation keeps every tool');
  const both = store([{ kind: 'code', severity: 'high', file: 'src/a.js', tools: ['semgrep', 'gitleaks'] }]);
  assert.equal(box(grade({ security: both }, { env: REAL }), 'security').grade, 'C', 'another tool still reports it');
});

test('#597 readProjectGrades reads the store the security module writes', (t) => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'grades-597-'));
  t.after(() => fs.rmSync(ws, { recursive: true, force: true }));
  writeSecurityStore(securityRoot(ws), 'demo', store([{ kind: 'dependency', severity: 'high', package: 'lodash', fixedIn: '4.17.21' }]), NOW);
  const b = box(readProjectGrades(ws, 'demo', { now: NOW }), 'security');
  assert.equal(b.grade, 'C');
  assert.equal(b.asOf, RUN);
  assert.equal(box(readProjectGrades(ws, 'other', { now: NOW }), 'security').known, false);
});

test('#597 a secret with no file names the repository; its fix revokes before removing', () => {
  const b = box(grade({ security: store([{ kind: 'secret', severity: 'high', file: '' }]) }), 'security');
  assert.match(b.reason, /a secret in the repository/);
  assert.doesNotMatch(b.raise, / {2}| \./);
  assert.ok(b.raise.indexOf('Revoke') < b.raise.indexOf('remove'));
});

test('#597 a malicious package (a MAL- id among its ids, as the store keeps it) is removed, never upgraded', () => {
  for (const severity of ['critical', 'high']) {
    const b = box(grade({ security: store([{ kind: 'dependency', ids: ['GHSA-xxxx', 'MAL-2026-1'], severity, package: 'evil', fixedIn: '9.9.9' }]) }), 'security');
    assert.match(b.raise, /Remove evil/);
    assert.doesNotMatch(b.raise, /pgrade/);
    assert.equal(b.safe, false, 'removing a malicious package is never the safe suggestion');
  }
});

test('#597 between findings of the same severity, the reason names the highest CVSS, the first row of the tab', () => {
  const b = box(grade({ security: store([
    { id: 'a', kind: 'dependency', severity: 'high', cvss: 7.1, package: 'aaa', fixedIn: '1.0.1' },
    { id: 'b', kind: 'dependency', severity: 'high', cvss: 8.8, package: 'bbb', fixedIn: '2.0.1' },
  ]) }), 'security');
  assert.match(b.reason, /bbb/);
});

const parts = (n) => Array.from({ length: n }, (_, i) => ({ path: `p${i}`, tests: 'covered' }));
const quality = (problems) => ({ asOf: RUN, files: 100, problemFiles: Array.from({ length: problems }, (_, i) => ({ path: `q${i}.js` })) });
const testsWithFew = { asOf: RUN, testFiles: 10, parts: [...parts(3), { path: 'core', tests: 'few' }] };

test('#597 the safe suggestion: tests, or an upgrade with its fix ready that is not a major', () => {
  const kinds = (r) => r.suggestions.map((s) => `${s.kind}:${s.box}`);
  // security C (an upgrade), quality E, tests B: start quality, important security, safe tests
  const minor = grade({ security: store([{ kind: 'dependency', severity: 'high', package: 'lodash', fixedIn: '4.17.21' }]), quality: quality(20), tests: testsWithFew });
  assert.deepEqual(kinds(minor), ['start:quality', 'important:security', 'safe:tests']);
  // tests in order: an upgrade with its fix ready is safe, a refactoring is not
  const upgrade = grade({ security: store([{ kind: 'dependency', severity: 'high', package: 'lodash', fixedIn: '4.17.21' }]), quality: quality(20), tests: { ...testsWithFew, parts: parts(4) } });
  assert.deepEqual(kinds(upgrade), ['start:quality', 'important:security']);
  const quiet = grade({ security: store([{ kind: 'dependency', severity: 'high', package: 'lodash', fixedIn: '4.17.21' }]), quality: quality(2), tests: { ...testsWithFew, parts: parts(4) }, activity: null });
  assert.deepEqual(kinds(quiet), ['start:security', 'important:quality']);
  // a major upgrade, a secret and a refactoring are never "safe"
  const major = grade({ security: store([{ kind: 'dependency', severity: 'medium', package: 'lodash', fixedIn: '5.0.0', major: true }]), quality: quality(20), tests: { ...testsWithFew, parts: parts(4) }, activity: null });
  assert.equal(box(major, 'security').safe, false);
  const secret = grade({ security: store([{ kind: 'secret', severity: 'high', file: 'x' }]) });
  assert.equal(box(secret, 'security').safe, false);
  assert.equal(box(grade({ quality: quality(20) }), 'quality').safe, false);
});

test('#597 tests: no parts and no test count is "not known yet", not E', () => {
  const b = box(grade({ tests: { asOf: RUN, parts: [] } }), 'tests');
  assert.equal(b.known, false);
  assert.equal(b.grade, null);
  assert.ok(b.missing);
  assert.equal(box(grade({ tests: { asOf: RUN, testFiles: 0, parts: [] } }), 'tests').grade, 'E');
});

test('#597 the texts follow the interface language, English by default', () => {
  const facts = { security: store([{ kind: 'dependency', severity: 'high', package: 'lodash', fixedIn: '4.17.21' }]), quality: quality(20) };
  const en = grade(facts, { lang: 'en' });
  const pt = grade(facts, { lang: 'pt-BR' });
  assert.equal(box(en, 'security').word, 'Needs attention');
  assert.notEqual(box(pt, 'security').word, box(en, 'security').word);
  assert.notEqual(box(pt, 'quality').reason, box(en, 'quality').reason);
  assert.notEqual(box(pt, 'activity').word, box(en, 'activity').word);
  assert.deepEqual(pt.boxes.map((b) => b.grade), en.boxes.map((b) => b.grade), 'the language never changes a grade');
});

test('#597 in pt-BR the severity is the Security tab\'s word, in "de severidade X"', () => {
  const words = { critical: 'crítica', high: 'alta', medium: 'média' };
  for (const [severity, word] of Object.entries(words)) {
    const b = box(grade({ security: store([{ kind: 'dependency', severity, package: 'lodash', fixedIn: '4.17.21' }]) }, { lang: 'pt-BR' }), 'security');
    assert.match(b.reason, new RegExp(`de severidade ${word}`), `${severity}: ${b.reason}`);
    assert.doesNotMatch(b.reason, new RegExp(`\\b${severity}\\b`), 'never the English word');
  }
  const light = box(grade({ security: store([{ kind: 'dependency', severity: 'low', package: 'x' }]) }, { lang: 'pt-BR' }), 'security');
  assert.match(light.reason, /de severidade baixa/);
});
