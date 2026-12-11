// The steps only the exploratory battery needs (#222, features/exploratory/, docs/agents/testing/exploratory.md):
// a real restart of the same app on the same workspace and data folder (e2e.restart(), fixtures.js; "I reload
// the app" of app.steps.js only reloads the window), the Setup's Back, its ▶ Install confirmation opened and
// never confirmed, and a Next locked with its reason. Every other step of the battery is an existing one.
// Locators:
//   setup, setup-back, setup-next, setup-check-again   the first-run Setup (packages/ui-kit/setup.js)
//   setup-cli-<id>, setup-install-<id>                a tool's card and its ▶ Install button
//   confirm-modal                                     the app's confirm dialog, its action button (role button
//                                                     named "▶ Run", packages/ui-kit/command-hint.js) primary

const { expect } = require('@playwright/test');
const { Given, When, Then } = require('./fixtures');
// the tools by the name their card reads: features/support/tools.js (shared with setup.steps.js)
const { cliId: toolId } = require('../support/tools');

const CHECK_TIMEOUT = 45000;
const setup = (page) => page.getByTestId('setup');

// a first start (empty workspace and data folder) on a machine whose AI CLIs answer as ready or signed out
// (the E2E hooks of orchestrator-ai-choice.steps.js, simulation only)
Given('the app is open on a new workspace of a machine where {string} and {string} are ready', async ({ e2e }, first, second) => {
  await e2e.open({ empty: true, env: { CRAFTORIO_E2E_CLI_READY: `${toolId(first)},${toolId(second)}` } });
});

Given('the app is open on a new workspace of a machine where {string} is ready and {string} is not signed in', async ({ e2e }, ready, signedOut) => {
  await e2e.open({ empty: true, env: { CRAFTORIO_E2E_CLI_READY: toolId(ready), CRAFTORIO_E2E_CLI_SIGNED_OUT: toolId(signedOut) } });
});

// quits the app and starts it again on the same folders: what was saved must still be there
When('I restart the app', async ({ e2e }) => {
  const page = await e2e.restart();
  await page.waitForLoadState('domcontentloaded');
});

When("I go back a step in the Setup", async ({ e2e }) => {
  const s = setup(e2e.window);
  const before = await s.locator('[aria-current="step"]').getAttribute('data-testid');
  await expect(s.getByTestId('setup-back')).toBeEnabled();
  await s.getByTestId('setup-back').click();
  await expect(s.locator('[aria-current="step"]')).not.toHaveAttribute('data-testid', before);
});

// C5: ▶ Install asks first (the confirm is then cancelled with "I press Cancel in the confirm dialog",
// fronts/build/features/steps/backlog.steps.js): never confirmed, nothing is installed
When("I press ▶ Install on the Setup's card of {string}", async ({ e2e }, name) => {
  const install = setup(e2e.window).getByTestId(`setup-install-${toolId(name)}`);
  await expect(install).toBeVisible({ timeout: CHECK_TIMEOUT });
  await install.click();
});

Then('the confirm dialog asks first, its action button in the action colour', async ({ e2e }) => {
  const confirm = e2e.window.getByTestId('confirm-modal');
  await expect(confirm).toBeVisible();
  const action = confirm.getByRole('button', { name: '▶ Run', exact: true });
  await expect(action).toBeVisible();
  await expect(action).toHaveClass(/primary/);
});

Then("the Setup's card of {string} still reads {string}", async ({ e2e }, name, status) => {
  await expect(setup(e2e.window).getByTestId(`setup-cli-${toolId(name)}`)).toContainText(status, { timeout: CHECK_TIMEOUT });
});

// C7: whatever the wording, a locked Next is disabled and says why in its title
Then("the Setup's Next is locked and says why", async ({ e2e }) => {
  const s = setup(e2e.window);
  await expect(s.getByTestId('setup-check-again'), 'the tools are checked').toBeEnabled({ timeout: CHECK_TIMEOUT });
  const next = s.getByTestId('setup-next');
  await expect(next).toBeDisabled();
  await expect(next).toHaveAttribute('title', /\S/);
});
