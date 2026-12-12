// #607 (the new project import, part 2): the questions, "All right?" and the project active. Acceptance tests, written
// before the code, on the whole page (project-import-607-page.js: the engine faked at window.api). The design:
// craftorio-docs assets/issues/project-import/. The contract assumed here:
// - That's right (import-confirm) on "What I understood" opens the first question; data-screen is the question's id of
//   packages/shared/import-rules.js (changes, test_environment or delivery, when_release, ai_merge), then `summary`;
// - the facts given to the rules: every fact of the readings done, canPush from the state's access.push, the corrected
//   baseBranch / releaseBranch over them;
// - each question is the kit's component (window.Question, packages/ui-kit/question.js), the recommended option, or the
//   person's earlier answer, already marked; saved at each change as picks.answers (saveOnboardingWizard);
// - the branch is picked in the marked card of test_environment (question-pick) from projectInputHints' branchList
//   [{ name, lastCommitAt }]; question-warning warns, never blocks;
// - "All right?": import-summary-line data-key, with import-summary-value, import-summary-reason, import-summary-change;
//   data-changed="true" on a line another answer changed; import-summary-cost; import-activate;
// - in place on a line, after Change: import-choice data-value (kind, docs), import-summary-input + import-summary-done
//   (test_command, check_command), import-workflow data-type selects (workflows);
// - Activate: api.updateProject (the record's keys), then api.finishOnboarding, then the project's page with Next steps.
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('./project-import-607-page');

const SLOW = { timeout: 60000 };
const { ALONE, DEVELOP, STAGE, TEAM } = P;

// ---- the questions, one click each when the person agrees ----------------------------------------------------------

// the approved examples (regras.json `exemplos`) that end in different settings: the facts, the questions asked and
// what the project's record gets when the person agrees with everything (values by hand, import-rules-examples-595.test.js)
const EXAMPLES = [
  {
    name: 'one person, nothing published, no tests', facts: ALONE,
    asked: ['changes', 'test_environment', 'when_release', 'ai_merge'],
    saved: { mode: 'local', base: 'main', production: 'main', aiMerges: false, push: 'no' },
  },
  {
    name: 'one person with a develop branch', facts: DEVELOP,
    asked: ['changes', 'test_environment', 'when_release', 'ai_merge'],
    saved: { mode: 'local', base: 'develop', production: 'main', aiMerges: true, push: 'yes' },
  },
  {
    name: 'a team on main', facts: TEAM,
    asked: ['changes', 'test_environment', 'when_release', 'ai_merge'],
    saved: { mode: 'remote', base: 'main', production: 'main', aiMerges: true, push: null },
  },
  {
    name: 'a team with a preview per pull request', facts: { ...TEAM, previews: 'yes', mainPublishes: 'customers', versions: 'per-merge', tagPublishes: 'no' },
    asked: ['changes', 'test_environment', 'when_release', 'ai_merge'],
    saved: { mode: 'remote', base: 'main', production: 'main', aiMerges: true, push: null },
  },
  {
    name: 'a team whose stage branch updates a test environment', facts: STAGE,
    asked: ['changes', 'test_environment', 'when_release', 'ask_first', 'ai_merge'],
    saved: { mode: 'remote', base: 'stage', production: 'main', aiMerges: true, push: null },
  },
  {
    name: 'a team on Git Flow', facts: { ...TEAM, testBranch: 'yes', baseBranch: 'develop', releaseBranches: 'yes', mainPublishes: 'customers', rc: 'yes' },
    asked: ['changes', 'test_environment', 'when_release', 'ai_merge'],
    saved: { mode: 'remote', base: 'develop', production: 'main', aiMerges: true, push: null },
  },
  {
    name: 'a project of someone else, through a fork', facts: { ...TEAM, tests: 'unit+e2e', versions: 'milestone', rc: 'yes' }, access: { push: false },
    asked: ['changes', 'ai_merge'],
    saved: { mode: 'fork', base: 'main', production: 'main', aiMerges: false, push: null },
  },
];

for (const { name, facts, access, asked, saved } of EXAMPLES) {
  test(`#607 ${name}: one click per question when agreeing, and Activate saves its settings`, SLOW, async () => {
    const page = await P.toQuestions({ facts, access });
    assert.deepEqual(await P.agree(page), asked);
    await P.activate(page);
    const patch = P.savedPatch(page);
    assert.deepEqual({
      mode: patch.runDefaults?.mode,
      base: patch.runDefaults?.base_branch,
      production: patch.productionBranch,
      aiMerges: patch.autoMerge?.enabled,
      push: patch.workflowInputs?.feature?.push_after_merge ?? null,
    }, saved);
  });
}

test('#607 a question comes with the recommended option marked and its reason said', SLOW, async () => {
  const page = await P.toQuestions({ facts: TEAM });
  assert.equal(P.marked(page), 'remote');
  assert.equal(P.within(P.card(page, 'remote'), 'question-recommended').length, 1, 'the recommended mark is on "In a team"');
  const reason = P.parts(page, 'question-balloon').filter((el) => el.getAttribute('data-kind') === 'reason').map(P.plain).join(' ');
  assert.match(reason, /several people|\d+ people/);
});

test('#607 going back shows the earlier question with the person\'s answer marked', SLOW, async () => {
  const page = await P.toQuestions();
  await P.answer(page, 'remote');
  P.onScreen(page, 'test_environment');
  await P.press(page, 'import-back');
  P.onScreen(page, 'changes');
  assert.equal(P.marked(page), 'remote');
});

test('#607 a branch corrected in "What I understood" is the branch of the questions', SLOW, async () => {
  const page = await P.toQuestions({ facts: DEVELOP, wizard: { step: 'understood', picks: { corrections: { baseBranch: 'homolog' } }, finished: false } });
  await P.answer(page);
  P.onScreen(page, 'test_environment');
  assert.match(P.plain(P.card(page, 'local')), /homolog/);
});

test('#607 an event of the engine keeps the option the person marked', SLOW, async () => {
  const page = await P.toQuestions();
  await P.mark(page, 'remote');
  for (const fn of page.handlers.onOnboardingChanged || []) fn(page.state());
  await P.settle(10);
  P.onScreen(page, 'changes');
  assert.equal(P.marked(page), 'remote');
});

// ---- leaving and coming back ------------------------------------------------------------------------------------------

test('#607 left on a question, the import comes back on it with the answers kept', SLOW, async () => {
  const page = await P.toQuestions();
  await P.answer(page, 'remote');
  P.onScreen(page, 'test_environment');
  await P.press(page, 'import-later');
  assert.equal(P.screen(page), null, 'Continue later closes the import');
  assert.deepEqual([page.record.wizard.step, page.record.wizard.picks.answers?.changes], ['test_environment', 'remote']);
  await P.open(page);
  P.onScreen(page, 'test_environment');
  await P.press(page, 'import-back');
  assert.equal(P.marked(page), 'remote');
});

// ---- the branch, changed in place ---------------------------------------------------------------------------------------

test('#607 the test branch is picked in its card, from the project\'s branches through a filter, and becomes the base branch', SLOW, async () => {
  const page = await P.toQuestions({ facts: STAGE });
  await P.answer(page);
  P.onScreen(page, 'test_environment');
  assert.deepEqual(await P.pickBranch(page, 'homolog', 'homo'), ['homolog']);
  assert.match(P.plain(P.card(page, 'branch')), /homolog/);
  await P.agree(page);
  assert.match(P.plain(P.line(page, 'test_environment')), /homolog/);
  await P.activate(page);
  assert.equal(P.savedPatch(page).runDefaults?.base_branch, 'homolog');
});

test('#607 the picked branch is the one the later questions name', SLOW, async () => {
  const page = await P.toQuestions({ facts: DEVELOP });
  await P.answer(page);
  P.onScreen(page, 'test_environment');
  await P.pickBranch(page, 'homolog');
  await P.answer(page);
  P.onScreen(page, 'when_release');
  await P.answer(page);
  P.onScreen(page, 'ai_merge');
  const text = P.plain(P.root(page));
  assert.deepEqual([/homolog/.test(text), /develop/.test(text)], [true, false]);
});

const warnings = (page) => P.within(P.card(page, P.marked(page)), 'question-warning').map(P.plain).join(' ').trim();

test('#607 a branch in use has no warning; one idle for months is warned about and allowed', SLOW, async () => {
  const page = await P.toQuestions({ facts: STAGE });
  await P.answer(page);
  P.onScreen(page, 'test_environment');
  assert.equal(warnings(page), '');
  await P.pickBranch(page, 'homolog');
  assert.match(warnings(page), /homolog.*7 months/);
  await P.answer(page);
  P.onScreen(page, 'when_release');
});

test('#607 the production branch picked as the test branch is warned about and allowed', SLOW, async () => {
  const page = await P.toQuestions({ facts: STAGE });
  await P.answer(page);
  P.onScreen(page, 'test_environment');
  await P.pickBranch(page, 'main');
  assert.match(warnings(page), /main/);
  await P.answer(page);
  P.onScreen(page, 'when_release');
});

// ---- recommend, never lock -----------------------------------------------------------------------------------------------

test('#607 with no tests the AI may still always merge: one sentence says what it means, and it is saved', SLOW, async () => {
  const page = await P.toQuestions({ facts: ALONE });
  await P.answer(page);
  await P.answer(page);
  await P.answer(page);
  P.onScreen(page, 'ai_merge');
  assert.equal(P.marked(page), 'see_first');
  await P.mark(page, 'always');
  const said = P.plain(P.root(page)).split('With no tests, nobody notices if something breaks, but for a proof of concept that is fine.').length - 1;
  assert.equal(said, 1, 'the sentence is said once');
  await P.answer(page);
  await P.activate(page);
  assert.equal(P.savedPatch(page).autoMerge?.enabled, true);
});

// ---- a project that is not online --------------------------------------------------------------------------------------------

for (const [lang, title] of [['en', 'How do people receive a new version?'], ['pt-BR', 'Como as pessoas recebem uma versão nova?']]) {
  test(`#607 a project that is not online asks how people receive a new version (${lang})`, SLOW, async () => {
    const page = await P.toQuestions({ facts: { ...ALONE, tests: 'unit', online: false }, lang });
    await P.answer(page);
    P.onScreen(page, 'delivery');
    assert.equal(P.plain(P.part(page, 'question-title')), title);
    assert.deepEqual(P.parts(page, 'question-option').map((el) => el.getAttribute('data-option-id')), ['registry', 'store', 'download']);
  });
}

// ---- the Oracle ----------------------------------------------------------------------------------------------------------------

const balloon = (page, kind) => P.parts(page, 'question-balloon').filter((el) => el.getAttribute('data-kind') === kind).map(P.plain).join(' ');

async function ask(page, text) {
  await P.press(page, 'question-open');
  const field = P.part(page, 'question-ask-input');
  assert.equal(!!field, true, 'a line to write a question in');
  page.dom.type(field, text);
  await P.press(page, 'question-ask-send');
}

test('#607 a ready question is answered without asking the AI', SLOW, async () => {
  const page = await P.toQuestions({ facts: TEAM });
  await P.press(page, 'question-open');
  const ready = P.parts(page, 'question-ready').find((el) => P.plain(el) === 'What is a pull request?');
  await P.click(page, ready, 'the ready question "What is a pull request?"');
  assert.match(balloon(page, 'answer'), /request to merge/);
  assert.equal(page.callsTo('askOracleQuestion').length, 0);
});

test('#607 a typed question goes to the Oracle for this project and screen, and its answer shows', SLOW, async () => {
  const page = await P.toQuestions({ facts: TEAM });
  await ask(page, 'Who approves?');
  const sent = page.callsTo('askOracleQuestion').map(([o]) => [o.screen, o.question]);
  assert.deepEqual(sent, [['changes', 'Who approves?']]);
  assert.match(balloon(page, 'answer'), /The Oracle answers this\./);
});

test('#607 the Oracle failing to answer does not stop the question', SLOW, async () => {
  const page = await P.toQuestions({ facts: TEAM, api: { askOracleQuestion: async () => { throw new Error('The AI did not answer.'); } } });
  await ask(page, 'Who approves?');
  assert.notEqual(balloon(page, 'error'), '', 'an error balloon');
  await P.answer(page);
  P.onScreen(page, 'test_environment');
});

// ---- "All right?" ---------------------------------------------------------------------------------------------------------------

test('#607 "All right?" lists the answers and every other choice filled in, none that the project does not have', SLOW, async () => {
  const page = await P.toSummary({ facts: TEAM });
  const keys = P.lineKeys(page);
  const expected = ['changes', 'test_environment', 'when_release', 'ai_merge', 'test_order', 'release_candidate', 'publisher', 'tests_where', 'kind', 'language', 'test_command', 'check_command', 'docs', 'workflows'];
  assert.deepEqual(expected.filter((k) => !keys.includes(k)), [], `missing lines (shown: ${keys.join(', ')})`);
  assert.deepEqual(['delivery', 'push', 'promote', 'ask_first', 'source'].filter((k) => keys.includes(k)), [], 'lines of questions that do not exist for this project');
});

test('#607 each filled line says its value, its reason and can be changed', SLOW, async () => {
  const page = await P.toSummary({ facts: TEAM });
  const empty = ['test_order', 'release_candidate', 'publisher', 'tests_where'].flatMap((key) => ['import-summary-value', 'import-summary-reason', 'import-summary-change']
    .filter((testid) => P.plain(P.within(P.line(page, key), testid)[0]) === '').map((testid) => `${key}: ${testid}`));
  assert.deepEqual(empty, []);
});

test('#607 Change opens the same cards, and the answer comes back to "All right?"', SLOW, async () => {
  const page = await P.toSummary({ facts: TEAM });
  await P.change(page, 'test_order');
  P.onScreen(page, 'test_order');
  assert.equal(P.marked(page), 'after');
  await P.answer(page, 'before');
  P.onScreen(page, 'summary');
  assert.match(P.plain(P.line(page, 'test_order')), /before the code/i);
});

test('#607 what the change of an answer changed is shown on its line', SLOW, async () => {
  const page = await P.toSummary({ facts: TEAM });
  assert.equal(P.parts(page, 'import-summary-line').filter((el) => el.getAttribute('data-changed') === 'true').length, 0, 'nothing changed yet');
  await P.change(page, 'changes');
  await P.answer(page, 'local');
  P.onScreen(page, 'summary');
  assert.equal(P.line(page, 'ai_merge')?.getAttribute('data-changed'), 'true');
  assert.match(P.plain(P.line(page, 'ai_merge')), /Changed because now you work alone\./);
});

// ---- where the tests run -----------------------------------------------------------------------------------------------------------

for (const [lang, title] of [['en', 'The tests run on this computer before the pull request'], ['pt-BR', 'Os testes rodam neste computador antes do pull request']]) {
  test(`#607 where the tests run is a line of "All right?", filled in with this computer (${lang})`, SLOW, async () => {
    const page = await P.toSummary({ facts: TEAM, lang });
    assert.equal(P.plain(P.line(page, 'tests_where')).includes(title), true, `the line says "${title}": ${P.plain(P.line(page, 'tests_where'))}`);
    await P.activate(page);
    assert.notEqual(P.savedPatch(page).runDefaults?.tests_where, 'ci');
  });
}

test('#607 the tests left to the pull request are saved as tests_where ci', SLOW, async () => {
  const page = await P.toSummary({ facts: TEAM });
  await P.change(page, 'tests_where');
  P.onScreen(page, 'tests_where');
  assert.equal(P.marked(page), 'local');
  await P.answer(page, 'ci');
  await P.activate(page);
  assert.equal(P.savedPatch(page).runDefaults?.tests_where, 'ci');
});

for (const [what, facts] of [['works with no pull request', { ...ALONE, tests: 'unit', ci: 'pr+release' }], ['has no CI on its pull requests', { ...TEAM, ci: 'release' }]]) {
  test(`#607 a project that ${what} is not offered to leave the tests to the pull request`, SLOW, async () => {
    const page = await P.toSummary({ facts });
    assert.equal(P.lineKeys(page).length > 0, true, 'the other lines are there');
    assert.equal(P.lineKeys(page).includes('tests_where'), false);
  });
}

test('#607 the tests left to the pull request come back here once the person works alone', SLOW, async () => {
  const page = await P.toSummary({ facts: TEAM });
  await P.change(page, 'tests_where');
  await P.answer(page, 'ci');
  await P.change(page, 'changes');
  await P.answer(page, 'local');
  assert.equal(P.lineKeys(page).includes('tests_where'), false, 'the line leaves with the pull requests');
  await P.activate(page);
  assert.notEqual(P.savedPatch(page).runDefaults?.tests_where, 'ci');
});

// ---- what today's import has and stays ----------------------------------------------------------------------------------------------

test('#607 the kind found can be corrected and the documents kept on this machine', SLOW, async () => {
  const page = await P.toSummary();
  for (const [key, value] of [['kind', 'backend'], ['docs', 'local']]) {
    await P.change(page, key);
    const choice = P.within(P.line(page, key), 'import-choice').find((el) => el.getAttribute('data-value') === value);
    await P.click(page, choice, `the choice "${value}" on the line "${key}"`);
  }
  await P.activate(page);
  const patch = P.savedPatch(page);
  assert.deepEqual([patch.kind, patch.docs], ['backend', { mode: 'local' }]);
});

test('#607 the commands found for the tests and the checks show, and a corrected one is saved', SLOW, async () => {
  const page = await P.toSummary();
  assert.match(P.plain(P.line(page, 'test_command')), /npm test/);
  assert.match(P.plain(P.line(page, 'check_command')), /npm run lint/);
  await P.change(page, 'test_command');
  const field = P.within(P.line(page, 'test_command'), 'import-summary-input')[0];
  assert.equal(!!field, true, 'a field to correct the command');
  page.dom.type(field, 'npm run test:unit');
  await P.press(page, 'import-summary-done');
  await P.activate(page);
  assert.equal(P.savedPatch(page).runDefaults?.test_command, 'npm run test:unit');
});

// Assumption (review of #607): a command the person empties is no command (the line's "none" reading,
// command_none_why), not the one found coming back.
test('#607 a command found and then emptied is saved as no command', SLOW, async () => {
  const page = await P.toSummary();
  await P.change(page, 'test_command');
  const field = P.within(P.line(page, 'test_command'), 'import-summary-input')[0];
  assert.equal(!!field, true, 'a field to correct the command');
  page.dom.type(field, '');
  await P.press(page, 'import-summary-done');
  assert.doesNotMatch(P.plain(P.line(page, 'test_command')), /npm test/, 'the line no longer shows the command found');
  await P.activate(page);
  assert.equal(P.savedPatch(page).runDefaults?.test_command, '');
});

test('#607 the production branch line, opened, closes without changing the branch', SLOW, async () => {
  const page = await P.toSummary({ facts: { ...TEAM, mainPublishes: 'customers' } });
  await P.change(page, 'production_branch');
  const done = P.within(P.line(page, 'production_branch'), 'import-summary-done')[0];
  await P.click(page, done, 'Done on the line "production_branch"');
  assert.equal(P.within(P.line(page, 'production_branch'), 'import-production-branch').length, 0, 'the line is closed');
  assert.match(P.plain(P.line(page, 'production_branch')), /\bmain\b/);
  await P.activate(page);
  assert.equal(P.savedPatch(page).productionBranch, 'main');
});

test('#718 the production line says nothing goes live when the repository does not publish', SLOW, async () => {
  const page = await P.toSummary();
  assert.match(P.plain(P.line(page, 'production_branch')), /Nothing goes to production yet/);
});

test('#607 the workflow of a kind of issue can be changed and is saved for that kind', SLOW, async () => {
  const page = await P.toSummary();
  await P.change(page, 'workflows');
  const select = P.within(P.line(page, 'workflows'), 'import-workflow').find((el) => el.getAttribute('data-type') === 'fix');
  assert.equal(!!select, true, 'a select for the issues of type fix');
  const refactor = Array.from(select.querySelectorAll('option')).map((o) => o.getAttribute('value')).find((v) => /^refactor(\.yaml)?$/.test(v || ''));
  assert.equal(typeof refactor, 'string', 'the installed workflow refactor is offered');
  select.value = refactor;
  select.dispatchEvent(new page.dom.classes.Event('change', { bubbles: true }));
  await P.settle(5);
  await P.activate(page);
  assert.equal(String(P.savedPatch(page).workflowKinds?.fix?.name).replace(/\.yaml$/, ''), 'refactor');
});

test('#607 a manifest that declares the way of working wins over what the history says', SLOW, async () => {
  const kind = (name) => ({ name, inputs: { mode: 'remote' } });
  const manifest = { version: 1, workflows: [{ name: 'feature' }, { name: 'fix' }], default: null, kinds: { feature: kind('feature'), fix: kind('fix') }, docs: null, errors: [] };
  const page = await P.toQuestions({ facts: ALONE, manifest });
  assert.equal(P.marked(page), 'solo-pr');
  assert.equal(P.within(P.card(page, 'solo-pr'), 'question-recommended').length, 1, 'recommended because the repository declares it');
  assert.match(balloon(page, 'reason'), /\.craftorio\/project\.yaml/);
});

test('#717 an unrelated manifest error preserves the decision to disable automatic merging', SLOW, async () => {
  const manifest = {
    auto_merge: { enabled: false, method: 'squash' },
    errors: ['.craftorio/project.yaml: workflows must be a list of { name, file?, category? }.'],
  };
  const wizard = { step: 'ai_merge', picks: {}, finished: false };
  const page = await P.importPage({ facts: TEAM, manifest, wizard });
  await P.open(page);
  P.onScreen(page, 'ai_merge');
  const marked = P.marked(page);
  const reason = balloon(page, 'reason');
  await P.answer(page);
  await P.activate(page);
  assert.deepEqual({
    marked,
    manifestReason: reason.includes('.craftorio/project.yaml'),
    autoMergeEnabled: page.record.project.autoMerge?.enabled,
  }, { marked: 'see_first', manifestReason: true, autoMergeEnabled: false });
});

test('#607 what the paid analyses may cost is said before anything is activated', SLOW, async () => {
  const page = await P.toSummary();
  assert.match(P.plain(P.part(page, 'import-summary-cost')), /\d/);
  assert.equal(page.callsTo('finishOnboarding').length + page.callsTo('analyzeOnboarding').length, 0, 'nothing started');
});

test('#719 the optional build can be added to the checks, and the summary says when no tests run', SLOW, async () => {
  const page = await P.toSummary({ facts: { ...ALONE, build_command: 'pnpm run build', tests_pass_empty: ['vitest run --passWithNoTests'] },
    hints: { runDefaults: { test_command: 'pnpm test', check_command: 'pnpm run lint' } } });
  assert.match(P.plain(P.line(page, 'tests')), /I found no tests.*pass without running tests/);
  await P.click(page, P.part(page, 'import-add-build'), 'Include in checks');
  assert.match(P.plain(P.line(page, 'check_command')), /pnpm run lint && pnpm run build/);
  await P.activate(page);
  assert.equal(P.savedPatch(page).runDefaults.check_command, 'pnpm run lint && pnpm run build');
});

test('#723 the invalid default workflow is explained and can be chosen during import', SLOW, async () => {
  const page = await P.toSummary({
    manifest: { errors: [], preferenceErrors: ['.craftorio/project.yaml: default "banana" must be one of: feature, custom.'] },
    repoWorkflows: ['feature', 'custom'].map((name) => ({ name, file: `${name}.yaml`, origin: 'repository', category: 'build', accepted: true })),
  });
  assert.match(P.plain(P.part(page, 'import-manifest-errors')), /banana.*feature, custom/);
  const select = P.part(page, 'import-default-workflow');
  assert.ok(select);
  select.value = 'custom';
  select.dispatchEvent(new page.dom.classes.Event('change', { bubbles: true }));
  await P.activate(page);
  assert.equal(P.savedPatch(page).defaultWorkflow, 'custom');
  assert.ok(P.savedPatch(page).workflows.some(({ name, origin }) => name === 'custom' && origin === 'repository'));
});

test('#723 an invalid default keeps every valid manifest workflow, one without a file too, as a choice', SLOW, async () => {
  const page = await P.toSummary({
    manifest: { errors: [], preferenceErrors: ['.craftorio/project.yaml: default "banana" must be one of: feature, custom.'], workflows: [{ name: 'feature' }, { name: 'custom' }] },
    repoWorkflows: [{ name: 'custom', category: 'build', origin: 'manifest' }],
  });
  const select = P.part(page, 'import-default-workflow');
  assert.deepEqual([...select.querySelectorAll('option')].map((option) => option.value), ['feature', 'custom']);
  select.value = 'custom';
  select.dispatchEvent(new page.dom.classes.Event('change', { bubbles: true }));
  await P.activate(page);
  assert.equal(P.savedPatch(page).defaultWorkflow, 'custom');
});

test('#723 activation saves the sensitive paths when marked and clears them when unmarked', SLOW, async () => {
  const paths = ['includes/config.php', 'pagamento'];
  for (const option of ['marked', 'none']) {
    const page = await P.toQuestions({ facts: { ...ALONE, sensitive: paths }, project: { sensitivePaths: ['old.sql'] } });
    while (P.screen(page) !== 'ask_first') await P.answer(page);
    await P.answer(page, option);
    await P.agree(page);
    await P.activate(page);
    assert.deepEqual(P.savedPatch(page).sensitivePaths, option === 'marked' ? paths : []);
  }
});

test('#723 the summary of a near-empty import neither estimates nor starts paid analysis', SLOW, async () => {
  const page = await P.toSummary({ facts: { ...ALONE, history: 'empty', near_empty: 'yes' }, hints: { language: null, runDefaults: {} } });
  assert.match(P.plain(P.part(page, 'import-summary-cost')), /no source code, test files or commands/);
  assert.equal(page.callsTo('architectureEstimate').length, 0);
  assert.equal(page.callsTo('seedEstimate').length, 0);
  await P.activate(page);
  assert.equal(page.callsTo('analyzeOnboarding').length, 0);
});

// ---- Activate --------------------------------------------------------------------------------------------------------------------------

test('#607 only Activate makes the project active, once its choices are saved', SLOW, async () => {
  const page = await P.toSummary({ facts: TEAM });
  assert.equal(page.callsTo('finishOnboarding').length, 0, 'not before Activate');
  assert.equal(page.record.project.active, false);
  await P.activate(page);
  const order = page.calls.map(([name]) => name).filter((name) => ['updateProject', 'finishOnboarding'].includes(name));
  assert.deepEqual([order.filter((n) => n === 'finishOnboarding').length, order[order.length - 1], order.length > 1], [1, 'finishOnboarding', true], order.join(', '));
  assert.equal(page.record.project.active, true);
});

test('#607 a project that could not be activated stays on "All right?", says why, and can be tried again', SLOW, async () => {
  let refuse = true;
  const page = await P.toSummary({
    api: { finishOnboarding: async () => { if (refuse) throw new Error('EBUSY: the project file is locked'); return {}; } },
  });
  await P.activate(page);
  P.onScreen(page, 'summary', 'the activation was refused');
  assert.match(P.plain(page.document.body), /EBUSY: the project file is locked/);
  refuse = false;
  await P.activate(page);
  assert.equal(P.screen(page), null, 'the import closes once the project is active');
});

test('#607 once active, the project\'s page opens with its Next steps card', SLOW, async () => {
  const page = await P.toSummary();
  await P.activate(page);
  assert.equal(P.screen(page), null, 'the import is closed');
  assert.equal(!!page.$('[data-testid="project-next-steps"]'), true, 'the Next steps card shows');
});

// ---- the keyboard and the screen reader ---------------------------------------------------------------------------------------------------

test('#607 Enter on the marked option goes on, with no mouse', SLOW, async () => {
  const page = await P.toQuestions();
  const el = P.option(page, 'local');
  assert.equal(!!el, true, 'the option "local"');
  el.focus();
  page.dom.keydown(el, 'Enter');
  await P.settle(15);
  P.onScreen(page, 'test_environment');
});

test('#607 each question and "All right?" move the focus to their title', SLOW, async () => {
  const page = await P.toQuestions();
  const focused = () => P.plain(page.document.activeElement);
  assert.equal(focused(), 'Do you work alone or in a team?');
  await P.answer(page);
  assert.equal(focused(), 'Do you have a test environment?');
  await P.answer(page);
  assert.equal(focused(), 'When do you publish?');
  await P.answer(page);
  assert.equal(focused(), 'May the AI merge by itself?');
  await P.answer(page);
  assert.equal(focused(), 'All right?');
});
