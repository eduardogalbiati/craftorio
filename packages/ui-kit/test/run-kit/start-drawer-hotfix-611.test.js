// #611 the Start panel's note on an urgent fix of a two-branch project (start-drawer.js renderHotfixBranches, the
// #start-hotfix-branches box): Remote says production then the work branch and two pull requests, Fork adds the
// original's production branch, Local says it is brought back; hidden with the hotfix off or one branch. Also: the
// box is in both pages that hold the Start panel (desktop and browser). The function runs in a sandbox, as
// renderer-start-drawer.test.js does, with the real shared ProjectBranches / RunInputs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { withI18n } = require('@craftorio/shared/test/i18n-sandbox.js');

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const drawerSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'start-drawer.js'), 'utf8');

function el() {
  const classes = new Set(['hidden']);
  return {
    textContent: '', innerHTML: '', value: '', dataset: {},
    classList: { contains: (c) => classes.has(c), toggle(c, force) { if (force) classes.add(c); else classes.delete(c); } },
    querySelector: () => null,
  };
}

// renders the note for these drawer inputs and project; { shown, text } (text: the note without tags)
function note(inputs, project = { id: 'p1', runDefaults: { base_branch: 'hml' }, productionBranch: 'prod' }) {
  const fn = /function renderHotfixBranches\(\) \{[\s\S]*?\n\}/.exec(drawerSrc);
  assert.ok(fn, 'renderHotfixBranches is in start-drawer.js');
  const els = new Map();
  const $ = (sel) => { if (!els.has(sel)) els.set(sel, el()); return els.get(sel); };
  $('#project-select').value = project ? project.id : '';
  const sandbox = withI18n({
    $, state: { wf: { inputs: { hotfix: {}, work_branch: {}, base_branch: {}, production_branch: {}, mode: {} } }, pipeline: null, projects: project ? [project] : [] },
    readInputs: () => ({ ...inputs }),
    esc: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
    ProjectBranches: require('@craftorio/shared/project-branches.js'),
    RunInputs: require('@craftorio/shared/run-inputs.js'),
  });
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(`${fn[0]}\nrenderHotfixBranches();`, sandbox);
  const box = $('#start-hotfix-branches');
  return { shown: !box.classList.contains('hidden'), text: String(box.innerHTML || box.textContent).replace(/<[^>]+>/g, '') };
}

test('#611 Remote: the Start panel says the fix starts from production, then a second pull request brings it to the work branch', () => {
  const { shown, text } = note({ hotfix: true, mode: 'remote', base_branch: 'hml', production_branch: '' });
  assert.equal(shown, true);
  assert.ok(text.indexOf('prod') >= 0 && text.indexOf('prod') < text.indexOf('hml'), text);
  assert.match(text, /two pull requests/i);
});

test('#611 Fork: the note says the first pull request goes to the original\'s production branch', () => {
  const { shown, text } = note({ hotfix: true, mode: 'fork', base_branch: 'hml', production_branch: '' });
  assert.equal(shown, true);
  assert.match(text, /original's prod/);
  assert.match(text, /hml/);
  assert.match(text, /two pull requests/i);
});

test('#611 Local: the note says it lands on production and is brought to the work branch, with no second pull request', () => {
  const { shown, text } = note({ hotfix: true, mode: 'local', base_branch: 'hml', production_branch: '' });
  assert.equal(shown, true);
  assert.ok(text.includes('prod') && text.includes('hml'), text);
  assert.doesNotMatch(text, /two pull requests/i);
});

test('#611 a common fix (hotfix off) shows no note', () => {
  assert.equal(note({ hotfix: false, mode: 'remote', base_branch: 'hml', production_branch: '' }).shown, false);
});

test('#611 a project with one branch shows no note', () => {
  assert.equal(note({ hotfix: true, mode: 'remote', base_branch: 'trunk', production_branch: '' }, { id: 'p1', runDefaults: { base_branch: 'trunk' } }).shown, false);
});

test('#611 both pages that hold the Start panel (desktop and browser) have the note\'s box', () => {
  for (const page of ['apps/desktop/renderer/index.html', 'apps/web/renderer/index.html']) {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    assert.equal(/id="start-hotfix-branches"[^>]*data-testid="start-hotfix-branches"|data-testid="start-hotfix-branches"[^>]*id="start-hotfix-branches"/.test(html), true, `${page} has #start-hotfix-branches with its test id`);
  }
});
