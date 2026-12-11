// #607: the full-screen import takes the place of today's dialog for everybody, from every door, and what was left half
// done in the old one goes on in the new. Acceptance tests, written before the code, on the whole page
// (project-import-607-page.js: settings with neither Developer mode nor the switch of #606). The contract assumed:
// - every New project entry and a card's Continue open #project-import; #project-wizard is never shown;
// - a project saved by the old wizard (repository with picks | analysis | review) opens in the new import, never on its
//   first screen, with its name;
// - a project of today (no `onboarding` on its record, active) has data-testid="project-questions" on its Projects card:
//   the import opens on the first question, each one marked with what the project has (ImportRules.fromSettings);
//   once they were answered (record.onboarding.finished) the button is gone.
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('./project-import-607-page');

const SLOW = { timeout: 60000 };

async function show(page, view) {
  page.run(`showView(${JSON.stringify(view)})`);
  await P.settle(20);
}

async function pressIt(page, selector) {
  const el = page.$(selector);
  assert.equal(!!el, true, `the page shows ${selector}`);
  el.click();
  await P.settle(20);
}

// ---- the doors -------------------------------------------------------------------------------------------------------

const DOORS = [
  ['Projects › New project', {}, async (page) => { await show(page, 'projects'); await pressIt(page, '#btn-new-project'); }],
  ['Projects with no project yet', { project: null }, async (page) => { await show(page, 'projects'); await pressIt(page, '#empty-new-project'); }],
  ['Home with no project yet', { project: null }, async (page) => { await show(page, 'dashboard'); await pressIt(page, '[data-home-act="project"]'); }],
  ['the header\'s project menu', {}, async (page) => {
    const select = page.$('#header-project');
    select.value = '__new__';
    select.dispatchEvent(new page.dom.classes.Event('change', { bubbles: true }));
    await P.settle(20);
  }],
  ['the setup\'s last step', { project: null }, async (page) => {
    page.run("window.Setup.open('first-project')");
    await P.settle(20);
    await pressIt(page, '[data-setup-project]');
  }],
];

for (const [door, opts, go] of DOORS) {
  test(`#607 ${door} opens the full-screen import, for everybody`, SLOW, async () => {
    const page = await P.importPage(opts);
    await go(page);
    assert.equal(P.screen(page), 'choose');
    assert.equal(P.shown(page, 'project-wizard'), false, 'today\'s dialog is not shown');
  });
}

test('#607 a card\'s Continue opens the full-screen import where it was left', SLOW, async () => {
  const page = await P.importPage({ wizard: { step: 'understood', picks: {}, finished: false } });
  await show(page, 'projects');
  await pressIt(page, '[data-act="continue"]');
  assert.equal(P.screen(page), 'understood');
  assert.equal(P.shown(page, 'project-wizard'), false, 'today\'s dialog is not shown');
});

// ---- left half done in the old dialog ------------------------------------------------------------------------------------

const PICKS = { source: 'import', repository: 'https://github.com/acme/web-shop.git', name: 'My shop' };
for (const step of ['repository', 'analysis', 'review']) {
  test(`#607 an import left at the old dialog's "${step}" goes on in the new one, its project kept`, SLOW, async () => {
    const page = await P.importPage({ wizard: { step, picks: PICKS, finished: false } });
    await P.open(page);
    assert.equal(P.shown(page, 'project-wizard'), false, 'today\'s dialog is not shown');
    assert.equal([null, 'choose', 'folder'].includes(P.screen(page)), false, `it does not start again (screen ${P.screen(page)})`);
    assert.match(P.plain(P.root(page).querySelector('header')), /My shop/);
  });
}

// ---- the projects of today ---------------------------------------------------------------------------------------------------

const TODAY = {
  active: true, onboarding: null,
  runDefaults: { base_branch: 'develop', mode: 'remote' }, productionBranch: 'main', autoMerge: { enabled: false, method: 'squash' },
};
const questionsButton = (page) => page.$('[data-testid="project-questions"]');

test('#607 a project of today may go through the questions, filled in with what it has', SLOW, async () => {
  // the history alone says one person and lets the AI merge: what the project has wins
  const page = await P.importPage({ project: TODAY, facts: P.DEVELOP, wizard: { step: 'repository', picks: {}, finished: true } });
  await show(page, 'projects');
  assert.equal(!!questionsButton(page), true, 'its card offers the questions');
  await P.click(page, questionsButton(page), 'the questions on the card');
  const seen = {};
  while (P.screen(page) !== 'summary') {
    assert.equal(Object.keys(seen).length < 9, true, `"All right?" comes after the questions (${Object.keys(seen).join(', ')})`);
    seen[P.screen(page)] = P.marked(page);
    await P.answer(page);
  }
  assert.deepEqual([Object.keys(seen)[0], seen.changes, seen.ai_merge], ['changes', 'remote', 'see_first']);
  await P.activate(page);
  const { runDefaults, productionBranch, autoMerge } = P.savedPatch(page);
  assert.deepEqual([runDefaults?.mode, runDefaults?.base_branch, productionBranch, autoMerge?.enabled], ['remote', 'develop', 'main', false]);
});

test('#607 the questions are offered once: not to a project that answered them, nor to one still being imported', SLOW, async () => {
  const offered = async (project) => {
    const page = await P.importPage({ project });
    await show(page, 'projects');
    assert.equal(!!page.$('[data-testid="project-card"]'), true, 'the project\'s card is shown');
    return !!questionsButton(page);
  };
  assert.deepEqual([
    await offered(TODAY),
    await offered({ active: true, onboarding: { step: 'summary', picks: {}, finished: true } }),
    await offered({ active: false, onboarding: { step: 'changes', picks: {}, finished: false } }),
  ], [true, false, false]);
});
