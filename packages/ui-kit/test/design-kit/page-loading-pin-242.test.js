// Pins how a page test loads the page today (#242), before index.html is generated from
// fronts/modules.json and the harness loads only the modules a test names: the script and
// stylesheet lists of both index.html files, how their scripts fall into the front modules, and
// what renderer-app-harness.js's pageScripts / scriptFile / loadApp give. Characterization: what
// the code does now, gaps included (the page order is not sorted by layer, see the last tests).

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { loadApp, pageScripts, scriptFile } = require('../renderer-app-harness');
const { frontModules, frontModulesOf } = require('../../../../scripts/source-tree');

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const DESKTOP = 'apps/desktop/renderer/index.html';
const WEB = 'apps/web/renderer/index.html';

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const scriptsOf = (rel) => [...read(rel).matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
const stylesOf = (rel) => [...read(rel).matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]);
// a page-relative src as a repository-relative path
const repoPath = (src) => path.posix.normalize(path.posix.join('apps/desktop/renderer', src));
const ownScripts = () => scriptsOf(DESKTOP).filter((src) => !src.includes('node_modules/'));

// #245: three scripts more than #242's count, dom.js and page-state.js (out of app.js) and page-boot.js;
// #519: one more, packages/shared/keep-awake-label.js; #388: one more, lab-panel.js; #389: one more, dialog.js;
// #595: two more, packages/shared/import-rules-data.js and import-rules.js
// #591: one more script and one more stylesheet, question.js and question.css
// #597: one more, packages/shared/security-finding-state.js
// #602: one more, packages/shared/oracle-ready-answers.js
// #611: one more, packages/shared/project-branches.js
// #606: two more scripts and one more stylesheet, project-import-screens.js, project-import.js and project-import.css
// #607: the old dialog left: three fewer scripts (the project-wizard files out, the import's parts in), and
// build/project-wizard (now the project-import files) loads before build/workflows
test('#242 the desktop page lists 296 scripts (5 of them vendor files) and 57 stylesheets', () => {
  assert.equal(scriptsOf(DESKTOP).length, 296);
  assert.equal(scriptsOf(DESKTOP).filter((src) => src.includes('node_modules/')).length, 5);
  assert.equal(stylesOf(DESKTOP).length, 57);
});

test('#242 the web page has the same stylesheets and the same scripts plus api-http.js', () => {
  assert.deepEqual(stylesOf(WEB), stylesOf(DESKTOP));
  const web = scriptsOf(WEB);
  assert.equal(web.length, 297);
  assert.equal(web.filter((src) => src === 'api-http.js').length, 1);
  assert.equal(scriptsOf(DESKTOP).includes('api-http.js'), false);
  assert.deepEqual(web.filter((src) => src !== 'api-http.js'), scriptsOf(DESKTOP));
});

test('#242 every own script of the page belongs to exactly one module of fronts/modules.json', () => {
  const map = frontModules(ROOT);
  const owners = ownScripts().map((src) => [repoPath(src), frontModulesOf(map, repoPath(src))]);
  assert.deepEqual(owners.filter(([, m]) => m.length !== 1).map(([f]) => f), []);
});

test('#242 the only stylesheet outside the module map is the vendor xterm.css', () => {
  const map = frontModules(ROOT);
  const outside = stylesOf(DESKTOP).map(repoPath).filter((f) => frontModulesOf(map, f).length !== 1);
  assert.deepEqual(outside, ['node_modules/@xterm/xterm/css/xterm.css']);
});

test('#242 the page loads 31 of the 33 modules, in this order of first script; page-api and composition load none', () => {
  const map = frontModules(ROOT);
  assert.equal(Object.keys(map.modules).length, 33);
  const order = [];
  for (const src of ownScripts()) {
    const [name] = frontModulesOf(map, repoPath(src));
    if (!order.includes(name)) order.push(name);
  }
  assert.deepEqual(order, [
    'base/models', 'base/i18n', 'base/design-kit', 'shell/frame', 'base/run-kit', 'shell/setup-and-clis',
    'shell/shell-and-home', 'shell/settings', 'shell/language', 'ai/home', 'ai/agents-and-oracle',
    'ai/night-watch', 'analyser/reports-and-analyses', 'build/product-owner', 'analyser/city-and-quality',
    'analyser/security', 'build/projects', 'build/home', 'build/artifacts', 'build/backlog', 'build/roadmap',
    'build/project-wizard', 'build/workflows', 'build/run-pull-requests', 'build/releases', 'build/run',
    'plan/home', 'plan/discovery', 'plan/documents', 'plan/inbox', 'plan/mockups',
  ]);
  assert.deepEqual(Object.keys(map.modules).filter((m) => !order.includes(m)).sort(), ['base/page-api', 'shell/composition']);
});

test('#242 the page order is not sorted by layer today: toast.js (design kit, layer 1) comes after a layer-3 script', () => {
  const map = frontModules(ROOT);
  const layerOf = (src) => map.modules[frontModulesOf(map, repoPath(src))[0]].layer;
  const scripts = ownScripts();
  const toast = scripts.indexOf('../../../packages/ui-kit/toast.js');
  assert.equal(toast > 0, true);
  assert.equal(layerOf(scripts[toast]), 1);
  assert.equal(scripts.slice(0, toast).some((src) => layerOf(src) === 3), true);
});

test('#242 the docs generator rewrites both committed pages byte for byte (their lists are generated today)', () => {
  const { renderIndexHtml, rendererAssets } = require('../../../../scripts/docs');
  for (const [app, rel] of [['apps/desktop', DESKTOP], ['apps/web', WEB]]) {
    assert.equal(renderIndexHtml(read(rel), ROOT, app) === read(rel), true, `${rel} differs from its generated lists`);
    assert.deepEqual(rendererAssets(ROOT, '.css', app), stylesOf(rel).filter((href) => !href.includes('node_modules/')));
    assert.deepEqual(rendererAssets(ROOT, '.js', app), scriptsOf(rel).filter((src) => !src.includes('node_modules/')));
  }
});

test('#242 pageScripts lists the 291 own scripts in page order, layer prefixes dropped, vendor files and api-http.js left out', () => {
  const names = pageScripts();
  assert.equal(names.length, 291);
  assert.equal(names[0], '../../../packages/shared/platforms/github.js');
  assert.equal(names[names.length - 1], 'views/mockups/mockups.js');
  assert.equal(names.includes('toast.js'), true);
  assert.equal(names.includes('app.js'), true);
  assert.equal(names.includes('views/backlog/backlog.js'), true);
  assert.equal(names.includes('api-http.js'), false);
  assert.equal(names.some((n) => n.includes('node_modules/')), false);
});

test('#242 scriptFile resolves a page-relative name to the file of its package or front', () => {
  const rel = (name) => path.relative(ROOT, scriptFile(name)).split(path.sep).join('/');
  assert.equal(rel('toast.js'), 'packages/ui-kit/toast.js');
  assert.equal(rel('views/backlog/backlog.js'), 'fronts/build/views/backlog/backlog.js');
  assert.equal(rel('views/discovery/discovery.js'), 'fronts/plan/views/discovery/discovery.js');
  assert.equal(scriptFile('no-such-script.js'), undefined);
});

test('#242 loadApp with no options runs the whole page without errors and registers 28 views', () => {
  const app = loadApp();
  assert.equal(app.errors.length, 0, app.errors.map((e) => `${e.script}: ${e.message}`).join('\n'));
  assert.deepEqual([...app.defs.keys()], [
    'setup', 'dashboard', 'settings', 'agents', 'errors', 'nightwatch', 'oracle', 'skills', 'usage', 'analytics',
    'project', 'artifacts', 'backlog', 'roadmap', 'projects', 'pulls', 'releases', 'run', 'runchat', 'sessions',
    'supervisor', 'workflows', 'arena', 'discovery', 'docs', 'duo', 'inbox', 'mockups',
  ]);
  assert.equal(app.run('typeof showToast'), 'function');
});

test('#242 loadApp({ fronts }) keeps the scripts outside the fronts and only the named fronts\' views', () => {
  const app = loadApp({ fronts: ['build'] });
  assert.equal(app.errors.length, 0, app.errors.map((e) => `${e.script}: ${e.message}`).join('\n'));
  assert.deepEqual([...app.defs.keys()], [
    'setup', 'dashboard', 'settings', 'artifacts', 'backlog', 'roadmap', 'projects', 'pulls', 'releases', 'run',
    'runchat', 'sessions', 'supervisor', 'workflows',
  ]);
});

test('#242 loadApp({ only }) runs only the scripts the filter keeps: no screen scripts leaves the setup view and the kit', () => {
  const app = loadApp({ only: (name) => !name.startsWith('views/') });
  assert.equal(app.errors.length, 0, app.errors.map((e) => `${e.script}: ${e.message}`).join('\n'));
  assert.deepEqual([...app.defs.keys()], ['setup']);
  assert.equal(app.run('typeof showToast'), 'function');
});
