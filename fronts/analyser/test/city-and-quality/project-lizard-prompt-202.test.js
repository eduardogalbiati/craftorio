// #202 acceptance (written before the code): the Health tab (fronts/analyser/views/project/project-health.js, where the
// Architecture facts are shown since #730) asks to install lizard when the facts leave code files unmeasured that
// lizard would measure and lizard is missing on the engine's machine. In a mini DOM with the harness of
// project-architecture-facts-386.test.js; the facts are the service's answer (architecture:facts) built by hand.
// The contract this file pins (assumptions, the developer implements them):
// - facts.model.complexity.unmeasured_code = { count, extensions, languages, lizard_installed, install, files }
//   (packages/engine/test/project/architecture-lizard-prompt-202.test.js pins how the engine fills it);
// - the prompt (data-testid "architecture-lizard-prompt", visible without opening "Git numbers") shows when count > 0,
//   lizard_installed is false and the machine setting askInstallLizard is not false (state.settings, or api.getSettings());
//   its text has the count and the languages ("3 arquivos de código ficam sem medição de complexidade (TSX, Rust…).
//   Instalar o lizard agora?");
// - "Install" (data-testid "architecture-lizard-install") carries data-run-command = unmeasured_code.install: the
//   run-command confirmation (packages/ui-kit/command-hint.js) runs it in the command terminal, on the engine's machine
//   (term:open kind 'command' or, from the browser UI, the engine's job);
// - "Not now" (data-testid "architecture-lizard-later") hides it and saves nothing: the next time the tab opens, it asks again;
// - "Don't ask again" (data-testid "architecture-lizard-never") calls api.setSettings({ askInstallLizard: false });
// - when the terminal of that install command ends (onSuggestedCommandExit, command-hint.js), the facts are read again
//   with refresh: true (re-measured with lizard).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const pageFileOf = (rel) => require('../../../../scripts/source-tree').pageFile(path.join(__dirname, '..', '..', '..', '..'), rel);
const { withI18n } = require('@craftorio/shared/test/i18n-sandbox');
const { createDom } = require('@craftorio/ui-kit/test/mini-dom');
const I18n = require('@craftorio/shared/i18n.js');

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const hash = '33'.repeat(20);
const INSTALL = 'python -m pip install --user lizard';

const UNMEASURED = {
  count: 3, extensions: ['.rs', '.tsx'], languages: ['TSX', 'Rust'], lizard_installed: false, install: INSTALL,
  files: [
    { file: 'src/App.tsx', extension: '.tsx', lizard: true, reason: null },
    { file: 'src/lib.rs', extension: '.rs', lizard: true, reason: null },
    { file: 'crates/core/src/more.rs', extension: '.rs', lizard: true, reason: null },
  ],
};
const NONE = { count: 0, extensions: [], languages: [], lizard_installed: false, install: INSTALL, files: [] };

function makeModel(unmeasured) {
  const file = (name, lines, language, complexity) => ({
    file: name, lines, language, commits: 3, last_change: '2026-10-01T00:00:00Z', hotspot: lines * 3, rank: 1, co_change: null,
    complexity, worst: complexity, functions: complexity == null ? null : 1, quadrant: complexity == null ? null : 'Healthy Closure', score: complexity == null ? null : 0.2,
  });
  return {
    branch: 'main', commits: 3, head: { commit: hash, date: '2026-10-10T12:00:00Z' }, window: { since: null, until: null }, shallow: false,
    include_mass: true, mass_changes: [], pairs: [], frames: [], danger_zone: [],
    excluded: { build: 0, generated: 0, lock: 0, project: 0, tests: 0, vendored: 0 },
    files: [file('src/a.js', 40, 'JavaScript', 4), file('src/App.tsx', 30, 'TypeScript', null), file('src/lib.rs', 20, 'Rust', null), file('crates/core/src/more.rs', 20, 'Rust', null)],
    languages: [{ language: 'JavaScript', lines: 40, files: 1 }, { language: 'Rust', lines: 40, files: 2 }, { language: 'TypeScript', lines: 30, files: 1 }],
    complexity: {
      status: 'measured', tool: 'the app (JavaScript, TypeScript)', metric: 'cyclomatic', functions: 1, check: null,
      unmeasured: unmeasured.count ? ['Rust', 'TypeScript'] : [], needed: unmeasured.count ? ['lizard'] : [],
      reason: unmeasured.count ? 'lizard is not installed' : null, install: unmeasured.count ? 'pip install lizard' : null,
      unmeasured_code: unmeasured,
    },
  };
}

function loadWindow({ unmeasured = UNMEASURED, settings = { askInstallLizard: true } } = {}) {
  const calls = { facts: [], setSettings: [] };
  const exitListeners = [];
  const api = {
    architectureFacts: async (projectId, opts) => {
      calls.facts.push(JSON.parse(JSON.stringify(opts || {})));
      return { state: 'ok', model: makeModel(unmeasured), exclude: [], gate: [] };
    },
    architectureReport: async () => ({ report: null, findings: [], gone: [], runsSince: 0 }),
    listArchitectureReports: async () => [],
    architectureEstimate: async () => ({ estimate: null }),
    architectureCity: async () => ({ state: 'not-git', model: null, validation: null }),
    chainEstimate: async () => null,
    getSettings: async () => JSON.parse(JSON.stringify(sandbox.state.settings)),
    setSettings: async (patch) => {
      calls.setSettings.push(JSON.parse(JSON.stringify(patch)));
      sandbox.state.settings = { ...sandbox.state.settings, ...patch };
      return JSON.parse(JSON.stringify(sandbox.state.settings));
    },
    onEvent: () => () => {},
  };
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask, Promise,
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    localStorage: { getItem: () => null, setItem: () => {} }, sessionStorage: { getItem: () => null, setItem: () => {} },
    api, state: { projects: [{ id: 'p1', name: 'fixture', folder: 'C:/fixture' }], simulationOnly: true, settings: { ...settings } },
    esc: (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`),
    errMsg: (e) => String(e?.message || e), fmtNum: (n) => String(n), fmtUsd: (n) => `US$ ${n}`, showToast: () => {},
    onSuggestedCommandExit: (fn) => { exitListeners.push(fn); },
  };
  const dom = createDom({ window: sandbox });
  Object.assign(sandbox, { window: sandbox, document: dom.document }, dom.classes);
  dom.classes.Element.prototype.getContext = () => null;
  withI18n(sandbox);
  vm.createContext(sandbox);
  const shared = ['globs.js', 'json-schema.js', 'architecture-model.js', 'city-model.js', 'city-layout.js', 'architecture-facts-view.js'];
  for (const f of shared) vm.runInContext(fs.readFileSync(path.join(ROOT, 'packages', 'shared', f), 'utf8'), sandbox, { filename: f });
  vm.runInContext(fs.readFileSync(pageFileOf('date-range.js'), 'utf8'), sandbox, { filename: 'date-range.js' });
  vm.runInContext(fs.readFileSync(pageFileOf('views/project/project-health.js'), 'utf8'), sandbox, { filename: 'project-health.js' });
  dom.document.addEventListener('click', (e) => sandbox.ProjectHealth.onClick(e));
  const box = dom.document.createElement('div');
  dom.document.body.appendChild(box);
  const click = (el) => el.dispatchEvent(new dom.classes.MouseEvent('click', { bubbles: true, cancelable: true }));
  return { PH: sandbox.ProjectHealth, box, calls, click, exitListeners };
}

const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
const q = (root, id) => root.querySelector(`[data-testid="${id}"]`);
const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const text = (el) => norm(el?.textContent);
const isHidden = (el) => el.hasAttribute('hidden') || String(el.getAttribute('class') || '').split(/\s+/).includes('hidden');
// shown: no hidden ancestor, not inside a closed <details> (beyond its summary)
function shown(el, root) {
  if (!el) return false;
  for (let cur = el; cur && cur !== root && cur.nodeType === 1; cur = cur.parentNode) {
    if (isHidden(cur)) return false;
    const parent = cur.parentNode;
    if (parent && parent.nodeType === 1 && parent.localName === 'details' && !parent.hasAttribute('open') && cur.localName !== 'summary') return false;
  }
  return true;
}
const promptShown = (w) => shown(q(w.box, 'architecture-lizard-prompt'), w.box);

async function open(opts) {
  const w = loadWindow(opts);
  w.PH.show('p1', w.box);
  await settle();
  return w;
}

test('Health shows incomplete HTML even with zero lizard candidates', async (t) => {
  I18n.setLanguage('pt-BR');
  t.after(() => I18n.setLanguage('en'));
  const files = [{ file: 'app.html', lizard: false, partial: true }];
  const w = await open({ unmeasured: { ...NONE, files } });
  assert.equal(promptShown(w), false);
  const summary = q(w.box, 'architecture-unmeasured').querySelector('summary');
  assert.ok(shown(summary, w.box));
  assert.match(text(summary), /1 arquivo com medição incompleta/);
  assert.match(text(q(w.box, 'architecture-unmeasured-file')), /app\.html.*parcial/i);
});

test('#202 unmeasured code files lizard reads and no lizard: the prompt shows with the count and the languages', async () => {
  const w = await open();
  assert.equal(promptShown(w), true, 'the prompt is visible');
  const line = text(q(w.box, 'architecture-lizard-prompt'));
  assert.match(line, /\b3\b/, line);
  assert.ok(line.includes('TSX') && line.includes('Rust'), line);
  for (const id of ['architecture-lizard-install', 'architecture-lizard-later', 'architecture-lizard-never']) assert.equal(shown(q(w.box, id), w.box), true, id);
});

test('#202 pt-BR: "3 arquivos de código ficam sem medição de complexidade (TSX, Rust…). Instalar o lizard agora?"', async (t) => {
  I18n.setLanguage('pt-BR');
  t.after(() => I18n.setLanguage('en'));
  const w = await open();
  const line = text(q(w.box, 'architecture-lizard-prompt'));
  assert.match(line, /3 arquivos de código ficam sem medição de complexidade/, line);
  assert.ok(line.includes('TSX') && line.includes('Rust'), line);
  assert.match(line, /Instalar o lizard agora\?/, line);
  assert.equal(text(q(w.box, 'architecture-lizard-install')), 'Instalar');
  assert.equal(text(q(w.box, 'architecture-lizard-later')), 'Agora não');
  assert.equal(text(q(w.box, 'architecture-lizard-never')), 'Não perguntar de novo');
});

test('#202 every code file measured: no prompt', async () => {
  const w = await open({ unmeasured: NONE });
  assert.equal(q(w.box, 'architecture-lizard-prompt'), null);
});

test('#202 lizard installed (files unmeasured for another reason): no prompt', async () => {
  const w = await open({ unmeasured: { ...UNMEASURED, lizard_installed: true } });
  assert.equal(q(w.box, 'architecture-lizard-prompt'), null);
});

test('#202 "Don\'t ask again" set on this machine: no prompt', async () => {
  const w = await open({ settings: { askInstallLizard: false } });
  assert.equal(q(w.box, 'architecture-lizard-prompt'), null);
});

test('#202 Install runs the engine\'s own lizard command through the run-command confirmation (command terminal on the engine)', async () => {
  const w = await open();
  const button = q(w.box, 'architecture-lizard-install');
  assert.ok(button, 'the Install button');
  assert.equal(button.getAttribute('data-run-command'), INSTALL);
});

test('#202 "Not now" hides the prompt, saves nothing, and the next time the tab opens it asks again', async () => {
  const w = await open();
  w.click(q(w.box, 'architecture-lizard-later'));
  await settle();
  assert.equal(promptShown(w), false, 'hidden after Not now');
  assert.deepEqual(w.calls.setSettings, []);
  w.PH.show('p1', w.box);
  await settle();
  assert.equal(promptShown(w), true, 'asked again the next time');
});

test('#202 "Don\'t ask again" saves askInstallLizard: false on this machine and hides the prompt', async () => {
  const w = await open();
  w.click(q(w.box, 'architecture-lizard-never'));
  await settle();
  assert.deepEqual(w.calls.setSettings, [{ askInstallLizard: false }]);
  assert.equal(promptShown(w), false);
  w.PH.show('p1', w.box);
  await settle();
  assert.equal(q(w.box, 'architecture-lizard-prompt'), null, 'not asked again');
});

test('#202 when the lizard install terminal ends, the facts are read again with refresh (re-measured)', async () => {
  const w = await open();
  assert.ok(w.exitListeners.length > 0, 'the tab follows the suggested commands\' exits');
  const before = w.calls.facts.length;
  for (const fn of w.exitListeners) fn({ command: INSTALL, exitCode: 0 });
  await settle();
  const after = w.calls.facts.slice(before);
  assert.ok(after.some((opts) => opts.refresh === true), JSON.stringify(after));
});

const refreshReads = (w, from = 0) => w.calls.facts.slice(from).filter((opts) => opts.refresh === true).length;

test('#202 review: the install tab closed (the exit listeners told once) re-reads the facts with refresh exactly once, and a later show does not refresh again', async () => {
  const w = await open();
  w.click(q(w.box, 'architecture-lizard-install'));
  await settle();
  const before = w.calls.facts.length;
  // command-hint.js tells each listener once per tab, on its exit or on its close (term-dock.js closeTab → tab.onClose)
  for (const fn of w.exitListeners) fn({ command: INSTALL, exitCode: undefined });
  await settle();
  assert.equal(refreshReads(w, before), 1, JSON.stringify(w.calls.facts.slice(before)));
  const afterExit = w.calls.facts.length;
  w.PH.show('p1', w.box);
  await settle();
  assert.equal(refreshReads(w, afterExit), 0, `no second refresh on show: ${JSON.stringify(w.calls.facts.slice(afterExit))}`);
});

test('#202 review: an exit of another command (not lizard\'s install) does not re-read the facts', async () => {
  const w = await open();
  const before = w.calls.facts.length;
  for (const fn of w.exitListeners) fn({ command: 'gh auth refresh -s user', exitCode: 0 });
  await settle();
  assert.equal(w.calls.facts.length - before, 0);
});

test('#202 review: after a click on Install, the next show re-reads the facts with refresh once, and the show after it does not', async () => {
  const w = await open();
  assert.equal(refreshReads(w), 0, 'the first read is not a refresh');
  w.click(q(w.box, 'architecture-lizard-install'));
  await settle();
  const before = w.calls.facts.length;
  w.PH.show('p1', w.box);
  await settle();
  assert.equal(refreshReads(w, before), 1, JSON.stringify(w.calls.facts.slice(before)));
  const second = w.calls.facts.length;
  w.PH.show('p1', w.box);
  await settle();
  assert.equal(w.calls.facts.length - second, 0, `no read on the second show: ${JSON.stringify(w.calls.facts.slice(second))}`);
});

test('#202 review: a show without a click on Install does not refresh the facts', async () => {
  const w = await open();
  const before = w.calls.facts.length;
  w.PH.show('p1', w.box);
  await settle();
  assert.equal(w.calls.facts.length - before, 0);
});

test('#202 review: no one-line command on the engine (install null, install_hint_key): the prompt shows the install prose and no Install button', async () => {
  const key = 'setup.install_text.lizard';
  const w = await open({ unmeasured: { ...UNMEASURED, install: null, install_hint_key: key } });
  assert.equal(promptShown(w), true, 'the prompt is visible');
  assert.equal(q(w.box, 'architecture-lizard-install'), null, 'no Install button');
  const hint = q(w.box, 'architecture-lizard-hint');
  assert.equal(shown(hint, w.box), true, 'the prose is shown');
  const en = JSON.parse(fs.readFileSync(path.join(ROOT, 'packages', 'shared', 'i18n', 'en.json'), 'utf8'));
  assert.ok(typeof en[key] === 'string' && en[key].length > 0, `${key} is in en.json`);
  assert.equal(text(hint), norm(en[key]));
  for (const id of ['architecture-lizard-later', 'architecture-lizard-never']) assert.equal(shown(q(w.box, id), w.box), true, id);
});

test('#202 review: neither a command nor a hint key: the prompt shows without Install and without prose', async () => {
  const w = await open({ unmeasured: { ...UNMEASURED, install: null, install_hint_key: null } });
  assert.equal(promptShown(w), true);
  assert.equal(q(w.box, 'architecture-lizard-install'), null);
  assert.equal(q(w.box, 'architecture-lizard-hint'), null);
});

test('#202 the prompt\'s texts are in both catalogs (same keys in en.json and pt-BR.json)', () => {
  const read = (lang) => JSON.parse(fs.readFileSync(path.join(ROOT, 'packages', 'shared', 'i18n', `${lang}.json`), 'utf8'));
  const en = read('en');
  const pt = read('pt-BR');
  for (const phrase of [/Instalar o lizard agora\?/, /^Agora não$/, /^Não perguntar de novo$/]) {
    const keys = Object.keys(pt).filter((k) => /lizard/i.test(k) && phrase.test(String(pt[k])));
    assert.ok(keys.length > 0, `pt-BR has a lizard prompt key for ${phrase}`);
    for (const k of keys) assert.ok(typeof en[k] === 'string' && en[k].length > 0, `en.json has ${k}`);
  }
});
