// #622 New menu 1: the thin bar of areas and the menu beside it. The sidebar's groups (#254) give way to
// areas: Home, Plan, Build, Understand, Projects, Automation on the bar, Terminals and Settings at its foot;
// each area holds its screens (by view id, a tab optional) and Plan, Build and Understand share one project
// selector. Checked here: the areas and their order, their names in both languages, the screens each one
// holds, that no screen registered today is left without a place (areaOf), that a view's nav entry names
// its area, and that the bar follows `showView` (deep links, notifications, palette, shortcuts) and names
// each icon button (aria-label and tooltip).
// The areas are packages/ui-kit/nav-groups.js (pure, no DOM: window.NavGroups in the page, module.exports
// in Node), required inside each test so this file loads before the new code exists. The views are the
// real page (test/renderer-app-harness.js loads index.html's scripts in a vm sandbox).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadApp, navEntries } = require('../renderer-app-harness');

const NAV_GROUPS = path.join(__dirname, '..', '..', 'nav-groups.js');
const I18N = path.join(__dirname, '..', '..', '..', 'shared', 'i18n');

const navGroups = () => {
  delete require.cache[require.resolve(NAV_GROUPS)];
  return require(NAV_GROUPS);
};

// the areas, top to bottom of the bar
function areas() {
  const { AREAS } = navGroups();
  assert.ok(Array.isArray(AREAS), 'NavGroups.AREAS is not an array');
  return AREAS;
}

const itemsOf = (id) => {
  const area = areas().find((a) => a.id === id);
  assert.ok(area, `no "${id}" area`);
  return area.items || [];
};

const catalog = (lang) => {
  const file = path.join(I18N, `${lang}.json`);
  delete require.cache[require.resolve(file)];
  return require(file);
};

// views no area holds, each reached another way: the run screen, its Artifacts and its chat (inside a run);
// the first-run setup (before the menu); the Oracle (its own icon at the bar's foot) and the Supervisor
// (a drawer); Write & Review and AI Arena (out of the menu since #648, opened from Documents).
// The project's tabs (`project`) and Analytics (a tab of Home) are not here: they keep a place.
const INSIDE_ANOTHER_SCREEN = ['arena', 'artifacts', 'duo', 'oracle', 'run', 'runchat', 'setup', 'supervisor'];

// the bar's button for an area: made by the page (createElement) or wired by a selector (index.html's markup)
const testidOf = (el) => el.dataset?.testid ?? el.getAttribute?.('data-testid');
function railButtons(app) {
  const made = app.created.filter((el) => /^rail-/.test(String(testidOf(el) ?? '')));
  const wired = [...app.elements.entries()]
    .filter(([sel]) => /^\[data-testid="rail-[\w-]+"\]$/.test(sel))
    .map(([sel, el]) => { if (!testidOf(el)) el.dataset.testid = /"(rail-[\w-]+)"/.exec(sel)[1]; return el; });
  return [...made, ...wired];
}
const currentRail = (app) => railButtons(app)
  .filter((el) => el.getAttribute('aria-current') === 'true')
  .map((el) => String(testidOf(el)));

test('the bar holds home, plan, build, understand, projects, automation, then terminals and settings at its foot; Plan, Build and Understand are of the chosen project', () => {
  const list = areas();
  assert.deepEqual(list.map((a) => a.id),
    ['home', 'plan', 'build', 'understand', 'projects', 'automation', 'terminals', 'settings']);
  assert.deepEqual(list.filter((a) => a.foot === true).map((a) => a.id), ['terminals', 'settings']);
  assert.deepEqual(list.filter((a) => a.project === true).map((a) => a.id), ['plan', 'build', 'understand']);
});

test('each area\'s name is an i18n key, in English Home, Plan, Build, Understand, Projects, Automation, Terminals, Settings, and translated in pt-BR', () => {
  const en = catalog('en');
  const pt = catalog('pt-BR');
  const list = areas();
  assert.deepEqual(list.map((a) => en[a.label]),
    ['Home', 'Plan', 'Build', 'Understand', 'Projects', 'Automation', 'Terminals', 'Settings']);
  for (const a of list) {
    const value = pt[a.label];
    assert.equal(typeof value, 'string', `pt-BR.json has no "${a.label}"`);
    assert.ok(value.trim().length > 0, `pt-BR "${a.label}" is empty`);
    assert.notEqual(value, a.label, `pt-BR "${a.label}" is the key itself`);
  }
});

test('Plan holds Inbox, Discovery, Documents and Mockups, in that order', () => {
  assert.deepEqual(itemsOf('plan').map((i) => i.view), ['inbox', 'discovery', 'docs', 'mockups']);
});

test('Build holds Backlog, Roadmap, Pull requests and Releases, in that order', () => {
  assert.deepEqual(itemsOf('build').map((i) => i.view), ['backlog', 'roadmap', 'pulls', 'releases']);
});

test('Automation holds Runs (the Workflows screen on its Runs tab), Workflows, Agents, Skills, Night watch and Usage, then the Developer-mode items', () => {
  const items = itemsOf('automation');
  const regular = items.filter((i) => !i.group);
  assert.deepEqual(regular.map((i) => i.view), ['workflows', 'workflows', 'agents', 'skills', 'nightwatch', 'usage']);
  assert.equal(regular[0].tab, 'runs');
  const firstDeveloper = items.findIndex((i) => i.group === 'developer');
  assert.ok(firstDeveloper >= regular.length, 'a Developer-mode item comes before a regular one');
});

test('Understand holds no What matters or Probe item yet, and each of its items opens a registered view', () => {
  const app = loadApp();
  const items = itemsOf('understand');
  assert.ok(items.length > 0, 'Understand holds no item');
  const names = items.map((i) => `${i.view}:${i.tab ?? ''}`);
  for (const n of names) assert.doesNotMatch(n, /matters|probe|importa|sonda/i);
  const unknown = items.map((i) => i.view).filter((v) => !app.defs.has(v));
  assert.deepEqual(unknown, []);
});

test('no screen is lost: every registered view has an area, but the ones reached another way (the run, a drawer, the first-run setup)', () => {
  const { areaOf } = navGroups();
  const app = loadApp();
  const homeless = [...app.defs.keys()]
    .filter((id) => !INSIDE_ANOTHER_SCREEN.includes(id))
    .filter((id) => areaOf(id) === null);
  assert.deepEqual(homeless, []);
});

test('areaOf gives null for a view no area holds, so a new screen without a place is caught', () => {
  const { areaOf } = navGroups();
  assert.equal(areaOf('no-such-view-622'), null);
});

test('areaOf: Home is the dashboard, Sessions are Terminals, Settings is Settings, Errors is in Automation\'s Developer-mode group', () => {
  const { areaOf } = navGroups();
  assert.equal(areaOf('dashboard'), 'home');
  assert.equal(areaOf('sessions'), 'terminals');
  assert.equal(areaOf('settings'), 'settings');
  assert.equal(areaOf('errors'), 'automation');
  const errors = itemsOf('automation').find((i) => i.view === 'errors');
  assert.equal(errors?.group, 'developer');
});

test('Settings holds the App, Factory and System groups, in that order, each with items that open the Settings screen', () => {
  const items = itemsOf('settings');
  const groups = [...new Set(items.map((i) => i.group))];
  assert.deepEqual(groups, ['app', 'factory', 'system']);
  for (const g of groups) assert.ok(items.filter((i) => i.group === g).length > 0, `the "${g}" group is empty`);
  assert.deepEqual([...new Set(items.map((i) => i.view))], ['settings']);
});

test('a view\'s nav entry names its area, one of the bar\'s', () => {
  const ids = areas().map((a) => a.id);
  const app = loadApp();
  const wrong = navEntries(app.defs)
    .filter((e) => !ids.includes(e.area))
    .map((e) => `${e.id}${e.tab ? `:${e.tab}` : ''}=${e.area}`);
  assert.deepEqual(wrong, []);
});

test('showView(\'roadmap\') makes Build the current area in the bar, and no other', async () => {
  const app = loadApp();
  await app.boot();
  app.run("showView('roadmap')");
  await app.settle();
  assert.deepEqual(currentRail(app), ['rail-build']);
});

test('showView(\'sessions\') makes Terminals the current area in the bar, and no other', async () => {
  const app = loadApp();
  await app.boot();
  app.run("showView('sessions')");
  await app.settle();
  assert.deepEqual(currentRail(app), ['rail-terminals']);
});

test('each area\'s button in the bar has a name (aria-label) and a tooltip (title)', async () => {
  const ids = areas().map((a) => a.id);
  const app = loadApp();
  await app.boot();
  const buttons = railButtons(app);
  for (const id of ids) {
    const btn = buttons.find((el) => testidOf(el) === `rail-${id}`);
    assert.ok(btn, `no rail-${id} button in the bar`);
    const label = String(btn.getAttribute('aria-label') ?? '').trim();
    const title = String(btn.getAttribute('title') ?? btn.title ?? '').trim();
    assert.ok(label.length > 0, `rail-${id} has no aria-label`);
    assert.ok(title.length > 0, `rail-${id} has no title`);
  }
});
