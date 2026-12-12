// Steps of the-questions.feature and all-right.feature in fronts/build/features/project-wizard/import/ (#607, acceptance
// tests written before the code): the import's questions, "All right?" and the project made active. The design:
// craftorio-docs assets/issues/project-import/ (mockup.html, layout.md). Reused from other step files: choosing the
// project, the reading and "What I understood" (project-import.steps.js), the local repositories (onboarding.steps.js),
// the Projects screen's cards (projects.steps.js), the project page's Next steps card (onboarding.steps.js).
// The repositories of "a local git repository of {string}" are features/support/import-repositories.js's.
//
// What the screens expose (the renderer's contract for these steps), roles and data-testid only:
//   project-import            data-screen = the question's id in packages/shared/import-rules-data.js (changes |
//                             test_environment | delivery | when_release | ai_merge), tests_where, or summary
//   a question                the kit's question component (packages/ui-kit/question.js): question-option (role=radio,
//                             named by its label, aria-checked), question-recommended, question-main, question-pick >
//                             question-pick-filter and question-pick-item[data-value], question-warning,
//                             question-balloon[data-kind], question-open, question-ready; the recommended option, or the
//                             person's own answer, already marked
//   summary                   import-summary-line[data-key=<question id | tests_where | test_command | …>] with
//                             import-summary-value, import-summary-reason (what the import filled in) and
//                             import-summary-change (opens the question; its main button comes back to the summary);
//                             import-summary-cost; import-activate
//   a project's card          project-questions, on an active project that never went through the questions
// What was saved is read back through the app's own window.api.listProjects().
// No step calls a model: the app runs with CRAFTORIO_SIMULATION_ONLY=1 (features/support/app.js).

const { expect } = require('@playwright/test');
const { Given, When, Then } = require('../../../../features/steps/fixtures');
const { importRepository } = require('../../../../features/support/import-repositories');

const LOAD_TIMEOUT = 30000;
// a question waits for the readings it needs (#599)
const READING_TIMEOUT = 90000;
const MAX_QUESTIONS = 8;
const MAX_TABS = 60;
// a card with a title and one line (layout.md, section 6), and the tolerance for a window's scaling
const CARD_HEIGHT = 80;
const PIXEL = 1;

// the lines of "All right?" as the scenarios say them
const LINES = {
  'alone or in a team': 'changes',
  "the AI's merge": 'ai_merge',
  'the test command': 'test_command',
  'the test environment': 'test_environment',
  'where the tests run': 'tests_where',
};
// the option whose words the design does not fix yet, by its id
const OPTION_IDS = { 'on the pull request': 'ci' };

const visible = (locator) => locator.filter({ visible: true });
const screen = (page) => page.getByTestId('project-import');
const options = (page) => visible(screen(page).getByTestId('question-option'));
const markedOption = (page) => visible(screen(page).locator('[data-testid="question-option"][aria-checked="true"]'));
const mainButton = (page) => screen(page).getByTestId('question-main');
const screenName = (page) => screen(page).getAttribute('data-screen');
const option = (page, label) => (OPTION_IDS[label]
  ? screen(page).locator(`[data-testid="question-option"][data-option-id="${OPTION_IDS[label]}"]`)
  : screen(page).getByRole('radio', { name: label, exact: true }));

function summaryLine(page, words) {
  const key = LINES[words];
  if (!key) throw new Error(`unknown line "${words}" of "All right?": one of ${Object.keys(LINES).join(', ')}`);
  return screen(page).locator(`[data-testid="import-summary-line"][data-key="${key}"]`);
}

// one click on the main button, then the next screen
async function goOn(page) {
  const from = await screenName(page);
  await expect(markedOption(page), `one answer marked on "${from}"`).toHaveCount(1, { timeout: READING_TIMEOUT });
  await expect(mainButton(page)).toBeEnabled();
  await mainButton(page).click();
  await expect(screen(page)).not.toHaveAttribute('data-screen', from, { timeout: LOAD_TIMEOUT });
}

async function savedProject(page, name) {
  return page.evaluate(async (n) => (await window.api.listProjects()).find((p) => p.name === n || p.id === n) || null, name);
}

// Tab (never a click) until `reached` says the focused element is the one; `reached` runs in the page
async function tabTo(page, reached, what) {
  for (let i = 0; i < MAX_TABS; i++) {
    if (await page.evaluate(reached)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`the keyboard never reached ${what} in the import`);
}

// ---- the projects -------------------------------------------------------------------------------------------------

Given('a local git repository of {string} is ready to import', async ({ e2e }, kind) => {
  if (!e2e.scratch) throw new Error('no scratch folder: open the app first');
  e2e.localRepo = importRepository(e2e.scratch, kind).url;
});

Given('the app is open with {string} missing from the import machine', async ({ e2e }, tool) => {
  await e2e.open({ env: { CRAFTORIO_E2E_ONBOARDING_MISSING_TOOLS: tool } });
});

Then('the import says how to install the missing tool {string} from {string}', async ({ e2e }, tool, site) => {
  const warning = visible(e2e.window.getByTestId('import-missing-tools'));
  await expect(warning).toContainText(`${tool} is missing.`);
  await expect(warning).toContainText(site);
});

Then('the import keeps {string} inactive because {string} is missing', async ({ e2e }, project, tool) => {
  await expect(visible(e2e.window.getByTestId('import-activate-error'))).toContainText(tool);
  expect((await savedProject(e2e.window, project))?.onboarding?.finished).toBe(false);
});

Given('the app is open with simulated platform deployments', async ({ e2e }) => {
  await e2e.open({ env: { CRAFTORIO_E2E_IMPORT_DEPLOYMENTS: '1' } });
});

// a project of today: its settings saved as the project page saves them
Given('the project {string} works in a team on {string}, with {string} in production and the AI merging by itself', async ({ e2e }, name, work, production) => {
  const page = e2e.window;
  await page.waitForFunction(() => typeof window.api?.updateProject === 'function', null, { timeout: LOAD_TIMEOUT });
  const project = await savedProject(page, name);
  expect(project?.id, `the project "${name}"`).toBeTruthy();
  await page.evaluate(([id, patch]) => window.api.updateProject(id, patch), [project.id, {
    autoMerge: { enabled: true },
    productionBranch: production,
    runDefaults: { ...(project.runDefaults || {}), base_branch: work, mode: 'remote' },
  }]);
});

const questionsButton = (page, name) => visible(page.getByTestId('projects-screen')).first()
  .getByTestId('project-card').filter({ hasText: name }).first()
  .getByTestId('project-questions');

When('I go through the questions of the project {string} from the Projects screen', async ({ e2e }, name) => {
  await expect(questionsButton(e2e.window, name)).toBeVisible({ timeout: LOAD_TIMEOUT });
  await questionsButton(e2e.window, name).click();
});

Then('the project {string} on the Projects screen no longer offers the questions', async ({ e2e }, name) => {
  await expect(visible(e2e.window.getByTestId('project-card')).filter({ hasText: name }).first()).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(questionsButton(e2e.window, name)).toHaveCount(0);
});

// ---- a question ------------------------------------------------------------------------------------------------------

When('I confirm what the import understood', async ({ e2e }) => {
  await screen(e2e.window).getByTestId('import-confirm').click();
  await expect(screen(e2e.window)).not.toHaveAttribute('data-screen', 'understood', { timeout: LOAD_TIMEOUT });
});

Then(/^the import (recommends|shows) "([^"]*)", already marked(, and says why)?$/, async ({ e2e }, how, label, why) => {
  const page = e2e.window;
  await expect(option(page, label)).toHaveAttribute('aria-checked', 'true', { timeout: READING_TIMEOUT });
  await expect(markedOption(page)).toHaveCount(1);
  if (how === 'recommends') await expect(option(page, label).getByTestId('question-recommended')).toBeVisible();
  if (why) await expect(visible(screen(page).locator('[data-testid="question-balloon"][data-kind="reason"]')).first()).toHaveText(/\w+\s+\w+/);
});

When(/^I go on with (the answer|every answer) already marked in the import$/, async ({ e2e }, how) => {
  const page = e2e.window;
  if (how === 'the answer') { await goOn(page); return; }
  for (let i = 0; i < MAX_QUESTIONS && (await screenName(page)) !== 'summary'; i++) await goOn(page);
  await expect(screen(page)).toHaveAttribute('data-screen', 'summary');
});

When('I accept the marked answers up to the {string} import question', async ({ e2e }, question) => {
  const page = e2e.window;
  for (let i = 0; i < MAX_QUESTIONS && ![question, 'summary'].includes(await screenName(page)); i++) await goOn(page);
  await expect(screen(page)).toHaveAttribute('data-screen', question);
});

Then('the import gives a reason mentioning {string}', async ({ e2e }, text) => {
  await expect(visible(screen(e2e.window).locator('[data-testid="question-balloon"][data-kind="reason"]')).first()).toContainText(text);
});

When('I mark {string} in the import', async ({ e2e }, label) => {
  await option(e2e.window, label).click();
  await expect(option(e2e.window, label)).toHaveAttribute('aria-checked', 'true');
});

// from wherever the focus is, Tab to the answers, the arrows to the one named, Enter to go on with it
When('I answer {string} in the import with the keyboard only', async ({ e2e }, label) => {
  const page = e2e.window;
  await expect(option(page, label)).toBeVisible({ timeout: READING_TIMEOUT });
  const from = await screenName(page);
  await tabTo(page, () => !!document.activeElement?.closest('[data-testid="project-import"] [data-testid="question-option"]'), 'the answers');
  const total = await options(page).count();
  const focused = () => option(page, label).evaluate((el) => el === document.activeElement);
  for (let i = 0; i < total && !(await focused()); i++) await page.keyboard.press('ArrowDown');
  expect(await focused(), `the arrows reach "${label}"`).toBe(true);
  await page.keyboard.press('Enter');
  await expect(screen(page)).not.toHaveAttribute('data-screen', from, { timeout: LOAD_TIMEOUT });
});

When("I filter the project's branches by {string} in the import and choose {string}", async ({ e2e }, text, branch) => {
  const root = screen(e2e.window);
  await markedOption(e2e.window).getByTestId('question-pick').click();
  const filter = visible(root.getByTestId('question-pick-filter'));
  await expect(filter).toBeVisible({ timeout: LOAD_TIMEOUT });
  await filter.fill(text);
  const items = visible(root.getByTestId('question-pick-item'));
  await expect(items, `the branches with "${text}"`).toHaveCount(1);
  await expect(items).toHaveAttribute('data-value', branch);
  await items.click();
  await expect(markedOption(e2e.window)).toContainText(branch);
});

Then('the import warns about the branch {string}, and lets me go on', async ({ e2e }, branch) => {
  const warning = visible(screen(e2e.window).getByTestId('question-warning'));
  await expect(warning).toHaveCount(1, { timeout: LOAD_TIMEOUT });
  await expect(warning).toContainText(branch);
  await expect(mainButton(e2e.window)).toBeEnabled();
});

Then('the import says once {string}, and lets me go on', async ({ e2e }, text) => {
  await expect(visible(screen(e2e.window).getByText(text))).toHaveCount(1);
  await expect(mainButton(e2e.window)).toBeEnabled();
});

Then("the import's Oracle answers the ready question {string} with {string}", async ({ e2e }, question, answer) => {
  const root = screen(e2e.window);
  await root.getByTestId('question-open').click();
  await root.getByTestId('question-ready').filter({ hasText: question }).click();
  await expect(visible(root.locator('[data-testid="question-balloon"][data-kind="answer"]')).last()).toContainText(answer, { timeout: LOAD_TIMEOUT });
});

Then("the import's Oracle answers my typed question {string} with {string}", async ({ e2e }, question, answer) => {
  const root = screen(e2e.window);
  await root.getByTestId('question-open').click();
  await root.getByTestId('question-ask-input').fill(question);
  await root.getByTestId('question-ask-send').click();
  await expect(visible(root.locator('[data-testid="question-balloon"][data-kind="answer"]')).last()).toContainText(answer, { timeout: LOAD_TIMEOUT });
});

Then("the import's answers are in the column from {int} to {int}, every card as tall as the others", async ({ e2e }, left, right) => {
  await expect(options(e2e.window).first()).toBeVisible({ timeout: READING_TIMEOUT });
  const boxes = await options(e2e.window).evaluateAll((els) => els.map((el) => { const b = el.getBoundingClientRect(); return { left: b.left, right: b.right, height: b.height }; }));
  expect(boxes.length, 'more than one answer').toBeGreaterThan(1);
  for (const [i, box] of boxes.entries()) {
    for (const [side, want] of [['left', left], ['right', right], ['height', CARD_HEIGHT]]) {
      expect.soft(Math.abs(box[side] - want), `answer ${i + 1}: ${side} ${box[side]}, the design's ${want}`).toBeLessThanOrEqual(PIXEL);
    }
  }
});

// ---- "All right?" -------------------------------------------------------------------------------------------------------

Then('every line of the import\'s "All right?" is filled in, with a reason for what I did not answer and what the analyses may cost', async ({ e2e }) => {
  const root = screen(e2e.window);
  const lines = root.getByTestId('import-summary-line');
  await expect(lines.first()).toBeVisible({ timeout: LOAD_TIMEOUT });
  const read = await lines.evaluateAll((els) => els.map((el) => ({
    key: el.getAttribute('data-key'),
    value: (el.querySelector('[data-testid="import-summary-value"]')?.textContent || '').trim(),
    reason: (el.querySelector('[data-testid="import-summary-reason"]')?.textContent || '').trim(),
  })));
  expect(read.filter((l) => !l.value).map((l) => l.key), 'lines with nothing filled in').toEqual([]);
  const keys = read.map((l) => l.key);
  for (const key of ['changes', 'test_environment', 'ai_merge', 'test_order']) expect(keys, 'the lines').toContain(key);
  expect(read.find((l) => l.key === 'test_order').reason, 'the reason of what the import filled in').toMatch(/\w+\s+\w+/);
  await expect(root.getByTestId('import-summary-cost')).toHaveText(/\S/);
});

Then("the import's line for {string} reads {string}", async ({ e2e }, words, text) => {
  await expect(summaryLine(e2e.window, words)).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(summaryLine(e2e.window, words)).toContainText(text);
});

Then('the import shows no line for {string}', async ({ e2e }, words) => {
  await expect(screen(e2e.window)).toHaveAttribute('data-screen', 'summary');
  await expect(summaryLine(e2e.window, words)).toHaveCount(0);
});

When("I change the import's line for {string} to {string}", async ({ e2e }, words, label) => {
  const page = e2e.window;
  await summaryLine(page, words).getByTestId('import-summary-change').click();
  await expect(screen(page)).toHaveAttribute('data-screen', LINES[words], { timeout: LOAD_TIMEOUT });
  await option(page, label).click();
  await mainButton(page).click();
  await expect(screen(page)).toHaveAttribute('data-screen', 'summary', { timeout: LOAD_TIMEOUT });
});

// "I try to activate": the import may refuse (#719: a missing tool), so it is not waited to close
When(/^I (try to )?activate the project in the import( with the keyboard only)?$/, async ({ e2e }, tryOnly, keyboard) => {
  const page = e2e.window;
  const activate = screen(page).getByTestId('import-activate');
  await expect(activate).toBeEnabled({ timeout: LOAD_TIMEOUT });
  if (keyboard) {
    await tabTo(page, () => document.activeElement?.getAttribute('data-testid') === 'import-activate', 'the Activate button');
    await page.keyboard.press('Enter');
  } else {
    await activate.click();
  }
  if (!tryOnly) await expect(screen(page)).toBeHidden({ timeout: LOAD_TIMEOUT });
});

// ---- what was saved --------------------------------------------------------------------------------------------------------

Then(/^the project "([^"]*)" is saved as "(local|remote|fork)", working on "([^"]*)" with "([^"]*)" in production, and the AI (merges by itself|waits for my yes)$/, async ({ e2e }, name, mode, work, production, merge) => {
  await expect.poll(async () => {
    const p = await savedProject(e2e.window, name);
    return p && { mode: p.runDefaults?.mode ?? null, work: p.runDefaults?.base_branch ?? null, production: p.productionBranch ?? null, merges: p.autoMerge?.enabled === true };
  }, { timeout: LOAD_TIMEOUT, message: `the settings of "${name}"` }).toEqual({ mode, work, production, merges: merge === 'merges by itself' });
});

Then('the project {string} is saved with its tests left to the pull request', async ({ e2e }, name) => {
  await expect.poll(async () => (await savedProject(e2e.window, name))?.runDefaults?.tests_where ?? null, { timeout: LOAD_TIMEOUT }).toBe('ci');
});

// #582: the test command the summary showed (found in the docs, not edited) is the one saved with the project
Then('the project {string} is saved with the test command {string}', async ({ e2e }, name, command) => {
  await expect.poll(async () => (await savedProject(e2e.window, name))?.runDefaults?.test_command ?? null, { timeout: LOAD_TIMEOUT }).toBe(command);
});
