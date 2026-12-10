// #218: the run defaults give an E2E selection. #571: the whole suite (`full`) for every project,
// with or without an e2e-suites.json: a map found in a project never turns a selection on (`changed`,
// `smoke` are options a project saves).
// Seam: runDefaultsWith (packages/engine/domains/project/project-run-defaults.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { runDefaultsWith } = require('../../domains/project/project-run-defaults');

const json = (v) => JSON.stringify(v, null, 2);
// a web app with its server and a Playwright suite (E2E on)
const FULL_STACK = {
  'package.json': json({ name: 'shop', scripts: { test: 'node --test', 'test:e2e': 'playwright test' }, dependencies: { react: '^19.0.0', 'react-dom': '^19.0.0', express: '^5.0.0' }, devDependencies: { '@playwright/test': '^1.50.0', vite: '^6.0.0' } }),
  'web/index.html': '<!doctype html><div id="root"></div>\n',
  'web/src/App.jsx': 'export default function App() { return <h1>Shop</h1>; }\n',
  'server/index.js': 'require("express")().listen(3000);\n',
  'playwright.config.js': 'module.exports = {};\n',
  'features/steps/shop.steps.js': '// steps\n',
};
const SUITES = json({ suites: [{ front: 'web', suite: 'cart', folder: 'features/cart', sources: ['web/src/cart/**'] }] });

function folderWith(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'run-defaults-218-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), content);
  }
  return dir;
}

const defaultsOf = (folder) => runDefaultsWith({ project: { id: 'shop', folder }, profile: { mode: 'local', tests: 'unit+e2e', languages: ['js'] }, defaultBranch: 'main' });

test('#218 #571 a project with an e2e-suites.json still runs the whole E2E suite (e2e_selection: full)', (t) => {
  const d = defaultsOf(folderWith(t, { ...FULL_STACK, 'e2e-suites.json': SUITES }));
  assert.equal(d.e2e_tests, 'write_and_run');
  assert.equal(d.e2e_selection, 'full');
});

test('#218 #571 a project without e2e-suites.json runs the whole E2E suite (e2e_selection: full)', (t) => {
  const d = defaultsOf(folderWith(t, FULL_STACK));
  assert.equal(d.e2e_tests, 'write_and_run');
  assert.equal(d.e2e_selection, 'full');
});

test('#218 #571 a project with no folder yet gets the whole E2E suite', () => {
  const d = runDefaultsWith({ project: { id: 'empty' }, profile: null, defaultBranch: 'main' });
  assert.equal(d.e2e_selection, 'full');
});
