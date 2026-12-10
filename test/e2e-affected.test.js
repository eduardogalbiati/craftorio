// CI's E2E selection and the nightly's failure list (owner decision of 2026-12-07):
// scripts/e2e-affected.js maps a PR's changed files to the screen suites it touched (its grep has no
// smoke: shard 1 adds it, #563, test/e2e-shards-563.test.js), scripts/e2e-failures.js lists the failed
// scenarios of a Playwright report.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { affected, parseArgs } = require('../scripts/e2e-affected');
const { failures, markdown } = require('../scripts/e2e-failures');

test('a change under a screen\'s sources selects that suite, anchored, without @smoke', () => {
  const res = affected({ files: ['fronts/ai/views/nightwatch/panel.js'] });
  assert.deepEqual(res.suites, ['night-watch']);
  assert.equal(res.count, 1);
  assert.equal(res.grep, '@screen-night-watch(?![-a-z])');
  const re = new RegExp(res.grep);
  assert.ok(re.test('Night watch › Open it @screen-night-watch'));
  assert.ok(!re.test('Start › Start a run @smoke'));
  assert.match(res.lines[0], /@screen-night-watch \(fronts\/ai\/views\/nightwatch\/panel\.js\)/);
});

test('a change that touches no screen selects nothing and says so', () => {
  const res = affected({ files: ['packages/engine/engine/affected-tests.js', 'README.md'] });
  assert.equal(res.count, 0);
  assert.equal(res.grep, '');
  assert.match(res.lines[0], /the smoke set only/);
});

test('a changed feature file selects the suite that holds it', () => {
  const res = affected({ files: ['fronts/ai/features/night-watch/anything.feature'] });
  assert.deepEqual(res.suites, ['night-watch']);
});

test('parseArgs reads --base, --head, --files and --all', () => {
  assert.deepEqual(parseArgs(['--base', 'HEAD^1']), { base: 'HEAD^1', head: 'HEAD', files: null, all: false });
  assert.deepEqual(parseArgs(['--files', 'a.js, b.js']), { base: null, head: 'HEAD', files: ['a.js', 'b.js'], all: false });
  assert.deepEqual(parseArgs(['--files', '']), { base: null, head: 'HEAD', files: [], all: false });
  assert.equal(parseArgs(['--all']).all, true);
});

test('failures lists the specs that are not ok, with their file and title', () => {
  const report = {
    suites: [{
      title: 'features/x.feature.spec.js',
      file: 'features/x.feature.spec.js',
      specs: [],
      suites: [{
        title: 'Backlog',
        specs: [
          { title: 'New card @screen-backlog', ok: false, file: 'features/x.feature.spec.js' },
          { title: 'Kanban @screen-backlog', ok: true, file: 'features/x.feature.spec.js' },
        ],
      }],
    }],
  };
  assert.deepEqual(failures(report), [{ file: 'features/x.feature.spec.js', title: 'Backlog › New card @screen-backlog' }]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-failures-'));
  const file = path.join(dir, 'results.json');
  fs.writeFileSync(file, JSON.stringify(report));
  assert.equal(markdown(file), '- `features/x.feature.spec.js` › Backlog › New card @screen-backlog');
  assert.match(markdown(path.join(dir, 'missing.json')), /no readable E2E report/);
  fs.rmSync(dir, { recursive: true, force: true });
});
