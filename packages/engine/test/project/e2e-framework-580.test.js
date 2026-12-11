// #580: a project's E2E suite is found by its framework, not only by an npm script. Acceptance tests, written before
// the code. Seam: detectE2eCommand(folder) of project-run-defaults.js → the command that runs the project's E2E
// suite, or null. A script of the project wins; without one, the framework it has installed and configured runs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { detectE2eCommand } = require('../../domains/project/project-run-defaults');

function folder(t, pkg, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-framework-580-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [rel, text] of Object.entries({ 'package.json': JSON.stringify(pkg), ...files })) fs.writeFileSync(path.join(dir, rel), text);
  return dir;
}

test('#580 a Playwright project with no e2e script runs its suite with playwright test', (t) => {
  const dir = folder(t, { name: 'shop', scripts: { test: 'vitest run' }, devDependencies: { '@playwright/test': '^1.50.0' } }, { 'playwright.config.ts': 'export default {};\n' });
  assert.match(String(detectE2eCommand(dir)), /\bplaywright test\b/);
});

test('#580 a Cypress project with no e2e script runs its suite with cypress run', (t) => {
  const dir = folder(t, { name: 'shop', devDependencies: { cypress: '^14.0.0' } }, { 'cypress.config.js': 'module.exports = { e2e: {} };\n' });
  assert.match(String(detectE2eCommand(dir)), /\bcypress run\b/);
});

test('#580 the project\'s own e2e script still wins over its framework', (t) => {
  const dir = folder(t, { name: 'shop', scripts: { e2e: 'playwright test --project=chromium' }, devDependencies: { '@playwright/test': '^1.50.0' } }, { 'playwright.config.ts': 'export default {};\n' });
  assert.equal(detectE2eCommand(dir), 'npm run e2e');
});

test('#580 a project with no E2E framework and no script has no E2E command', (t) => {
  assert.equal(detectE2eCommand(folder(t, { name: 'lib', scripts: { test: 'node --test' } })), null);
});
