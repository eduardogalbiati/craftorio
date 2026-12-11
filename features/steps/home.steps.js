// Steps of features/home.feature (#255): Home, the first screen, with its Overview and Analytics
// tabs. Locators are roles and data-testid only (skills/ui-conventions):
//   home-tab-overview, home-tab-analytics   Home's tabs (role="tab", named "Overview" / "Analytics")
//   home-flow-strip                         the flow from Inbox to Release
//   home-flow-stage (data-stage)            a stage: inbox, discovery, ready, todo, running, merged,
//                                           released (a stage without a screen is not rendered)
//   home-flow-count                         a stage's count (a span inside its card, digits only)
//   home-stage-card (data-stage)            #415: a stage's link card (a button: its count, label and
//                                           destination; opens its screen, filtered, by click or Enter)
//   home-start-workflow                     #415: Overview's primary "Start workflow" (opens the Start panel)
//   home-needs-you, home-needs-item         "What needs you" and its items (data-kind: gate,
//                                           failed-item, discovery), each with one action button
//   home-today                              the last 24 hours' summary (cost, runs, 24/7 occupancy)
// Analytics' own tabs: role="tablist" named "Analytics" (fronts/build/features/steps/run.steps.js opens them).

const { expect } = require('@playwright/test');
const { When, Then } = require('./fixtures');

// the stages in the order of the flow: label in the feature → data-stage
const STAGES = [
  ['Inbox', 'inbox'],
  ['Discovery', 'discovery'],
  ['Ready', 'ready'],
  ['Backlog To do', 'todo'],
  ['Running', 'running'],
  ['Merged locally', 'merged'],
  ['Released', 'released'],
];
const stageId = (label) => {
  const found = STAGES.find(([name]) => name === label);
  if (!found) throw new Error(`unknown stage "${label}" (one of ${STAGES.map(([n]) => n).join(', ')})`);
  return found[1];
};

const homeTab = (page, name) => page.getByTestId(`home-tab-${name.toLowerCase()}`);
const strip = (page) => page.getByTestId('home-flow-strip');
const stage = (page, label) => strip(page).locator(`[data-testid="home-flow-stage"][data-stage="${stageId(label)}"]`);
const needsYou = (page) => page.getByTestId('home-needs-you');
const needsItems = (page, kind) => needsYou(page).locator(kind ? `[data-testid="home-needs-item"][data-kind="${kind}"]` : '[data-testid="home-needs-item"]');
const analyticsTabs = (page) => page.getByRole('tablist', { name: 'Analytics', exact: true });

Then('Home is on its {string} tab', async ({ e2e }, name) => {
  const tab = homeTab(e2e.window, name);
  await expect(tab).toHaveRole('tab');
  await expect(tab).toHaveAccessibleName(name);
  await expect(tab).toHaveAttribute('aria-selected', 'true');
});

When('I open the {string} tab of Home', async ({ e2e }, name) => {
  const page = e2e.window;
  // Home's tabs exist only on Home: from another screen (a scenario that just came from Agents), open Home first
  if (!(await homeTab(page, name).isVisible())) {
    await page.getByRole('navigation').getByRole('button', { name: 'Home', exact: true }).click();
  }
  await homeTab(page, name).click();
});

Then('the flow strip shows its stages in the order of the flow, each with a count', async ({ e2e }) => {
  const page = e2e.window;
  await expect(strip(page)).toBeVisible();
  const stages = strip(page).getByTestId('home-flow-stage');
  await expect(stages.first()).toBeVisible();
  const order = STAGES.map(([, id]) => id);
  const shown = await stages.evaluateAll((els) => els.map((el) => el.getAttribute('data-stage')));
  expect(shown.length, 'the strip shows stages').toBeGreaterThan(0);
  // every stage is known, shown once, in the flow's order (a stage without a screen is left out)
  const positions = shown.map((id) => order.indexOf(id));
  expect(positions, `the stages ${shown.join(', ')}`).not.toContain(-1);
  expect(positions, 'the stages follow the flow').toEqual([...positions].sort((a, b) => a - b));
  expect(new Set(shown).size, 'no stage twice').toBe(shown.length);
  // left to right on screen too
  let lastX = -Infinity;
  for (const el of await stages.all()) {
    const box = await el.boundingBox();
    expect(box, 'a stage is visible').not.toBeNull();
    expect(box.x).toBeGreaterThan(lastX);
    lastX = box.x;
    await expect(el.getByTestId('home-flow-count')).toHaveText(/^\s*\d+\s*$/);
  }
});

Then('the flow strip shows the stages {string} and {string}', async ({ e2e }, a, b) => {
  for (const label of [a, b]) {
    await expect(stage(e2e.window, label), `the stage "${label}"`).toBeVisible();
    await expect(stage(e2e.window, label).getByTestId('home-flow-count')).toHaveText(/^\s*\d+\s*$/);
  }
});

// #415: a stage is a link card (data-testid="home-stage-card" data-stage="<id>": its number, its label and
// its destination, "To do in Backlog · Open Backlog →"), focusable; from the keyboard it opens the same
// place as the click (one definition for both, the suite's budget).
// Budget (e2e-suites.json, shell-and-home stepDefinitions 124 → 127): the suite was at its limit; the
// keyboard variant merged into the click step, but "reads as a link to", "I start a workflow from Home"
// and "the Start panel is open" (the closest steps name a workflow or check it is not shown) are new.
const stageCard = (page, label) => page.locator(`[data-testid="home-stage-card"][data-stage="${stageId(label)}"]`);

When(/^I open the "([^"]*)" stage of the flow( from the keyboard)?$/, async ({ e2e }, label, keyboard) => {
  const card = stageCard(e2e.window, label);
  if (!keyboard) {
    await card.click();
    return;
  }
  await card.focus();
  await expect(card).toBeFocused();
  await card.press('Enter');
});

Then('the {string} stage of the flow reads as a link to {string}', async ({ e2e }, label, destination) => {
  const card = stageCard(e2e.window, label);
  // focusable (a link or a button, the developer's choice), with its number and its destination
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute('data-stage', stageId(label));
  await card.focus();
  await expect(card).toBeFocused();
  await expect(card).toContainText(/\d/);
  await expect(card).toContainText(`Open ${destination}`);
});

// #415: Home's Overview has a primary "Start workflow" next to its title (with or without projects)
When('I start a workflow from Home', async ({ e2e }) => {
  const button = e2e.window.getByTestId('home-start-workflow');
  await expect(button).toHaveAccessibleName('Start workflow');
  await button.click();
});

// the Start panel is the app's drawer: closed it is visibility:hidden, open its own Start button
// (data-testid="start-workflow") shows
Then('the Start panel is open', async ({ e2e }) => {
  await expect(e2e.window.getByTestId('start-workflow')).toBeVisible({ timeout: 30000 });
});

Then('"What needs you" lists a waiting gate with its age', async ({ e2e }) => {
  const gate = needsItems(e2e.window, 'gate').first();
  await expect(gate).toBeVisible();
  // its age: "95 min", "1h 35m", "2 hours ago"…
  await expect(gate).toContainText(/\d+\s*(s|m|min|h|d|sec|second|minute|hour|day)/i);
});

Then('"What needs you" lists a failed roadmap item', async ({ e2e }) => {
  await expect(needsItems(e2e.window, 'failed-item').first()).toBeVisible();
});

Then('every item of "What needs you" offers one action', async ({ e2e }) => {
  const items = needsItems(e2e.window);
  await expect(items.first()).toBeVisible();
  for (const item of await items.all()) {
    await expect(item.getByRole('button').first(), 'the item\'s action').toBeEnabled();
  }
});

// the Home redesign (2026-11-28): "Last 24 hours" in place of "Today" (its test id kept)
Then('Home shows the last 24 hours\' summary', async ({ e2e }) => {
  const day = e2e.window.getByTestId('home-today');
  await expect(day).toBeVisible();
  await expect(day).toContainText('Last 24 hours');
  await expect(day).toContainText(/\d/);
});

// a tab's name may be longer than the feature's word ("Repository performance" for "Performance")
Then('the Analytics tabs offer {string}, {string}, {string} and {string}', async ({ e2e }, a, b, c, d) => {
  const tabs = analyticsTabs(e2e.window);
  await expect(tabs).toBeVisible();
  for (const name of [a, b, c, d]) {
    await expect(tabs.getByRole('tab', { name }), `the Analytics tab "${name}"`).toBeVisible();
  }
});

Then('the Analytics tab {string} is selected', async ({ e2e }, name) => {
  await expect(analyticsTabs(e2e.window).getByRole('tab', { name, exact: true })).toHaveAttribute('aria-selected', 'true');
});

Then('the Backlog screen is shown', async ({ e2e }) => {
  const page = e2e.window;
  await expect(page.getByTestId('backlog-board').or(page.getByTestId('backlog-list')).first()).toBeVisible();
});
