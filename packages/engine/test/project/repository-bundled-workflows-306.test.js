// #306: Craftorio's own repository runs on the bundled workflows only: its manifest
// (.craftorio/project.yaml) names bundled workflows by name and declares no `file:` workflow of its
// own, and .craftorio/workflows/ holds no copy, so importing this repository asks nothing to accept
// on the Workflows screen. Acceptance tests, written before the change.
//
// Seams: readManifest(ROOT) (packages/engine/domains/project/project-manifest.js), the repository's
// files, resolveWorkflow(name, dirs, { repo: ROOT }) (packages/engine/domains/workflow/workflows.js)
// and DefaultWorkflow.aliasOf (packages/shared/default-workflow.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const BUNDLED = path.join(ROOT, 'workflows');
const manifest = () => require('../../domains/project/project-manifest').readManifest(ROOT);

test('#306 this repository\'s manifest reads without errors and declares no workflow of its own (no `file:` entry)', () => {
  const m = manifest();
  assert.deepEqual(m.errors, []);
  assert.deepEqual(m.workflows.filter((w) => w.file).map((w) => w.name), []);
});

test('#306 this repository keeps no workflow copy under .craftorio/workflows/ (nothing to accept per commit)', () => {
  const dir = path.join(ROOT, '.craftorio', 'workflows');
  const copies = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.ya?ml$/i.test(f)) : [];
  assert.deepEqual(copies, []);
});

test('#306 every workflow the manifest names is a bundled workflow', () => {
  const names = manifest().workflows.map((w) => w.name);
  assert.equal(names.length > 0, true);
  assert.deepEqual(names.filter((n) => !fs.existsSync(path.join(BUNDLED, `${n}.yaml`))), []);
  for (const n of ['feature', 'fix', 'release', 'backlog-refresh']) assert.equal(names.includes(n), true, n);
});

test('#306 nothing lost: the default, the kinds and the products stay as they were', () => {
  const m = manifest();
  assert.equal(m.default, 'feature');
  const text = fs.readFileSync(path.join(ROOT, '.craftorio', 'project.yaml'), 'utf8');
  const doc = require('yaml').parse(text);
  assert.equal(doc.kinds.feature.name, 'feature');
  assert.equal(doc.kinds.feature.mode, 'local');
  // #573: Craftorio turns the project-wide push on explicitly (off by default elsewhere)
  assert.equal(String(doc.kinds.feature.push_after_merge), 'yes');
  assert.equal(doc.kinds.feature.e2e_command, 'npm run test:e2e');
  assert.equal(doc.kinds.feature.whole_test_command, 'npm run test:affected');
  assert.deepEqual(doc.kinds.feature.ui_folders, ['packages/ui-kit/', 'fronts/', 'apps/desktop/renderer/', 'apps/web/renderer/']);
  assert.equal(doc.kinds.feature.steps_folders.includes('features/steps'), true);
  assert.equal(doc.kinds.fix.name, 'fix');
  assert.equal(doc.kinds.fix.mode, 'remote');
  assert.deepEqual(m.productErrors, []);
  assert.deepEqual(m.products.map((p) => p.id), ['app', 'engine']);
});

test('#306 the manifest drops the comment that kept the repository\'s own heroes listed', () => {
  const text = fs.readFileSync(path.join(ROOT, '.craftorio', 'project.yaml'), 'utf8');
  assert.equal(/hero/i.test(text), false);
});

test('#306 the old name ai-development-local-hero still resolves, in this repository, to the bundled feature workflow in Local mode', () => {
  const { resolveWorkflow } = require('../../domains/workflow/workflows');
  const r = resolveWorkflow('ai-development-local-hero.yaml', [BUNDLED], { repo: ROOT });
  assert.equal(path.relative(ROOT, r.file).split(path.sep).join('/'), 'workflows/feature.yaml');
  assert.equal(r.origin === 'repository', false);
  assert.deepEqual(r.inputs, { mode: 'local' });
});

test('#306 the old name ai-development-remote-hero resolves, in this repository, to the bundled feature workflow in Remote mode', () => {
  const { resolveWorkflow } = require('../../domains/workflow/workflows');
  const r = resolveWorkflow('ai-development-remote-hero.yaml', [BUNDLED], { repo: ROOT });
  assert.equal(path.relative(ROOT, r.file).split(path.sep).join('/'), 'workflows/feature.yaml');
  assert.deepEqual(r.inputs, { mode: 'remote' });
});

test('#306 no doc points at the removed hero copies under .craftorio/workflows/', () => {
  const docs = ['README.md', 'CONTRIBUTING.md', 'AGENTS.md'].map((f) => path.join(ROOT, f)).filter((f) => fs.existsSync(f));
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith('.md') ? [path.join(dir, e.name)] : []));
  docs.push(...walk(path.join(ROOT, 'docs')));
  const hits = docs.filter((f) => /\.craftorio\/workflows\/ai-development-/.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(ROOT, f));
  assert.deepEqual(hits, []);
});

test('#306 the old name ai-development-local-hero stays an alias of feature.yaml (a saved setting or roadmap item)', () => {
  const { aliasOf } = require('../../../shared/default-workflow');
  assert.deepEqual(aliasOf('ai-development-local-hero'), { file: 'feature.yaml', inputs: { mode: 'local' } });
});
