// e2e-suites.json `"everyScreenInRuns": false`: a run tests the screens it touched plus @smoke, not every screen because
// a shared file changed. This repository used it for one morning and runs every suite again (owner, 2026-12-11).
// CI (scripts/e2e-affected.js) keeps every suite for such a file (#522, test/e2e-wide-change-522.test.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const { selectE2e } = require('../scripts/e2e-screens');
const { affected } = require('../scripts/e2e-affected');
const { readSuites } = require('../scripts/e2e-inventory');

const SHARED = 'packages/shared/run-inputs.js';
const SCREEN = 'fronts/analyser/views/project/project-seeds.js';
const names = (sel) => sel.suites.map((s) => s.suite);
const SMOKE = 'start.feature.spec.js › Start › Start a run @smoke';

test('a run with a shared file and one screen: only that screen and the smoke set, the shared file named', () => {
  const sel = selectE2e({ root: ROOT, files: [SHARED, SCREEN], everyScreen: false });
  assert.deepEqual(names(sel), ['reports-and-analyses']);
  assert.deepEqual(sel.wide, [SHARED]);
  assert.ok(new RegExp(sel.grep).test(SMOKE));
});

test('a run with shared files only: the smoke set, no suite', () => {
  const sel = selectE2e({ root: ROOT, files: [SHARED], everyScreen: false });
  assert.deepEqual(names(sel), []);
  assert.ok(new RegExp(sel.grep).test(SMOKE));
});

test('the default and CI still take every suite for a shared file', () => {
  const every = readSuites(ROOT).map((s) => s.suite).sort();
  assert.deepEqual(names(selectE2e({ root: ROOT, files: [SHARED] })).sort(), every);
  assert.equal(affected({ root: ROOT, files: [SHARED] }).count, every.length);
});

test('this repository leaves it off: its runs and its pull requests take every suite (owner, 2026-12-11)', () => {
  assert.notEqual(JSON.parse(fs.readFileSync(path.join(ROOT, 'e2e-suites.json'), 'utf8')).everyScreenInRuns, false);
  assert.match(fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8'), /"pull_request" \]; then node scripts\/e2e-affected\.js --all\b/);
});
