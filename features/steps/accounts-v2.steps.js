// Steps of features/settings/agents/accounts-v2.feature (#919): Settings › Agents and accounts, the page
// Settings › Agents & CLIs becomes with Accounts v2 on (the accountsV2 flag of settings.json).
// Locators are roles and data-testid only (skills/ui-conventions).
//
// What the scenario expects of the UI (NEW: added by #919):
//   tabs       a tablist of role tab: Accounts, Tools, Fallbacks, Model limits (no Distribution yet)
//   accounts-v2-count     the header's count, "4 of 8 available"
//   accounts-v2-row       one account, in the order the accounts were registered; inside it
//                         accounts-v2-name (the name) and accounts-v2-state (the state's words, nothing else)
//   accounts-v2-interval  the select of 30 minutes, 1 hour and 2 hours, saved at once as accountCooldownMinutes
// and (NEW: added by #920):
//   accounts-v2-add          the header's button that opens accounts-v2-form, whose fields are
//                            accounts-v2-form-provider and -form-type (selects, by value) and -form-name
//   accounts-v2-form-submit  "Add and sign in": saves the account and opens its terminal in the dock
//   accounts-v2-signing-in   the notice while that terminal is open: the account's name, and to close the terminal
//   accounts-v2-row          a signed-out subscription has the button "Sign in" (accounts-v2-sign-in)
// and of the dock: region "Terminals", its tabs (role tab) with their Close button, term-pane and xterm's
// textbox "Terminal input" (all existing).
//
// The accounts are written with the engine's own store into the scratch workspace, before the flag is
// turned on: no CLI, no sign-in and no provider is called. importedAt is set, so the accounts of
// today's Settings are never imported over them.

const fs = require('fs');
const path = require('path');
const { expect } = require('@playwright/test');
const { Given, When, Then } = require('./fixtures');

const LOAD_TIMEOUT = 30000;
const HOUR = 3600e3;
const engine = (m) => require(path.join(__dirname, '..', '..', 'packages', 'engine', m));
const visibleTestId = (page, id) => page.getByTestId(id).filter({ visible: true });
const accountId = (name) => name.toLowerCase().replace(/\W+/g, '-');

// What each situation of the table saves: the account's own fields, its limits and what the app learned of it
const SITUATIONS = {
  'signed in': () => ({ learned: { signIn: 'signed-in' } }),
  'signed out': () => ({ learned: { signIn: 'sign-in-again' } }),
  paused: () => ({ account: { paused: true }, learned: { signIn: 'signed-in' } }),
  'at its usage limit': (now) => ({ learned: { signIn: 'signed-in', blockedUntil: new Date(now + 2 * HOUR).toISOString() } }),
  'above its minimum': () => ({ limits: { minBalanceUsd: 5 }, learned: { signIn: 'signed-in', balance: 42 } }),
  'below its minimum': () => ({ limits: { minBalanceUsd: 5 }, learned: { signIn: 'signed-in', balance: 2 } }),
};

function seedOf(rows, now) {
  const at = new Date(now).toISOString();
  const seed = { accounts: [], limits: {}, state: {} };
  for (const { account: name, provider, type, situation } of rows) {
    if (!SITUATIONS[situation]) throw new Error(`no account situation "${situation}" (known: ${Object.keys(SITUATIONS).join(', ')})`);
    const id = accountId(name);
    const { account = {}, limits, learned: { signIn, balance, ...learned } } = SITUATIONS[situation](now);
    seed.accounts.push({ id, name, provider, type, dir: null, ...account });
    if (limits) seed.limits[id] = limits;
    seed.state[id] = { ...learned, signIn: { state: signIn, at }, ...(balance === undefined ? {} : { balance: { usd: balance, updatedAt: at } }) };
  }
  return seed;
}

Given('the app is open with Accounts v2 on and these accounts, the last one first in priority:', async ({ e2e }, table) => {
  await e2e.open();
  const workspace = engine('domains/workspace/workspace');
  const { writeConfig, writeState } = engine('domains/accounts/store');
  const ws = workspace.setupWorkspace(path.join(e2e.scratch, 'workspace'), { persist: false });
  const now = Date.now();
  const { accounts, limits, state } = seedOf(table.hashes(), now);
  const order = accounts.map((a) => a.id).reverse();
  await writeConfig(ws, { accounts, limits, order, importedAt: new Date(now).toISOString() }, { revision: 0 });
  await writeState(ws, { accounts: state }, { revision: 0 });
  workspace.writeSettings(ws, { accountsV2: true });
  await e2e.window.reload();
  await e2e.window.waitForLoadState('domcontentloaded');
});

Then('Agents and accounts has the tabs {string}, with {string} open', async ({ e2e }, names, open) => {
  const page = e2e.window;
  const tab = (name) => page.getByRole('tab', { name, exact: true }).filter({ visible: true });
  await expect(tab(open)).toHaveAttribute('aria-selected', 'true', { timeout: LOAD_TIMEOUT });
  const tabs = page.getByRole('tablist').filter({ visible: true }).filter({ has: page.getByRole('tab', { name: open, exact: true }) }).getByRole('tab');
  await expect(tabs).toHaveText(names.split(',').map((name) => name.trim()));
});

Then('the accounts list says {string}', async ({ e2e }, text) => {
  await expect(visibleTestId(e2e.window, 'accounts-v2-count')).toContainText(text, { timeout: LOAD_TIMEOUT });
});

Then('the accounts list reads, top to bottom:', async ({ e2e }, table) => {
  const rows = visibleTestId(e2e.window, 'accounts-v2-row');
  const expected = table.hashes();
  await expect(rows.getByTestId('accounts-v2-name')).toHaveText(expected.map((r) => r.account), { timeout: LOAD_TIMEOUT });
  await expect(rows.getByTestId('accounts-v2-state')).toHaveText(expected.map((r) => r.state));
});

When('the service pauses the account {string}', async ({ e2e }, name) => {
  const answer = await e2e.window.evaluate(async (id) => {
    try {
      const { revision } = await window.api.listAccounts();
      return await window.api.pauseAccount(revision, id);
    } catch (e) { return { thrown: String(e?.message || e) }; }
  }, accountId(name));
  expect(answer, 'window.api.pauseAccount').toMatchObject({ ok: true });
});

When('I choose {string} as the interval between attempts', async ({ e2e }, label) => {
  await visibleTestId(e2e.window, 'accounts-v2-interval').selectOption({ label });
});

// the file is replaced while it is saved: an unreadable moment is asked again
Then('the workspace keeps an interval of {int} minutes between attempts', async ({ e2e }, minutes) => {
  const file = path.join(e2e.scratch, 'workspace', 'settings.json');
  const saved = () => {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')).accountCooldownMinutes; } catch { return null; }
  };
  await expect.poll(saved, { timeout: LOAD_TIMEOUT }).toBe(minutes);
});

When('I open the {string} tab of Agents and accounts', async ({ e2e }, name) => {
  const tab = e2e.window.getByRole('tab', { name, exact: true }).filter({ visible: true });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
});

Then('Agents and accounts says {string}', async ({ e2e }, text) => {
  await expect(e2e.window.getByText(text, { exact: true }).filter({ visible: true })).toBeVisible({ timeout: LOAD_TIMEOUT });
});

// ---- #920: add an account and sign in ------------------------------------------------------------------------

// a made-up text in no provider's key format; a failure never prints it
const TEST_KEY = 'made-up-test-key-of-issue-920';
const termDock = (page) => page.getByRole('region', { name: 'Terminals', exact: true });

When('I add the {string} subscription {string} and sign in', async ({ e2e }, provider, name) => {
  const page = e2e.window;
  await visibleTestId(page, 'accounts-v2-add').click({ timeout: LOAD_TIMEOUT });
  const form = visibleTestId(page, 'accounts-v2-form');
  await form.getByTestId('accounts-v2-form-provider').selectOption(provider);
  await form.getByTestId('accounts-v2-form-type').selectOption('subscription');
  await form.getByTestId('accounts-v2-form-name').fill(name);
  await form.getByRole('button', { name: 'Add and sign in', exact: true }).click();
});

Then('the sign-in notice names {string} and says to close the terminal', async ({ e2e }, name) => {
  const notice = visibleTestId(e2e.window, 'accounts-v2-signing-in');
  await expect(notice).toContainText(name, { timeout: LOAD_TIMEOUT });
  await expect(notice).toContainText(/close the terminal/i);
});

When('I type a test key in the terminal and close it', async ({ e2e }) => {
  const page = e2e.window;
  const input = termDock(page).getByTestId('term-pane').filter({ visible: true }).getByRole('textbox', { name: 'Terminal input' });
  await input.focus();
  await expect(input).toBeFocused();
  await page.keyboard.type(TEST_KEY);
  await page.keyboard.press('Enter');
  await termDock(page).getByRole('tab', { selected: true }).getByRole('button', { name: 'Close', exact: true }).click();
  await expect(termDock(page)).toBeHidden({ timeout: LOAD_TIMEOUT });
});

Then('the sign-in of {string} is over, and its row offers {string}', async ({ e2e }, name, action) => {
  const page = e2e.window;
  await expect(visibleTestId(page, 'accounts-v2-signing-in')).toHaveCount(0, { timeout: LOAD_TIMEOUT });
  const row = visibleTestId(page, 'accounts-v2-row').filter({ has: page.getByText(name, { exact: true }) });
  await expect(row.getByRole('button', { name: action })).toBeEnabled({ timeout: LOAD_TIMEOUT });
});

// The files under `dir` that hold `text`. A file that goes away meanwhile holds nothing; SQLite's -shm is an index of
// its -wal, locked while the app is open
function filesWith(dir, text) {
  return fs.readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.endsWith('-shm'))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .filter((file) => {
      try { return fs.readFileSync(file).includes(text); } catch (e) {
        if (e.code === 'ENOENT') return false;
        throw e;
      }
    });
}

// The name proves that the search reads what the app saved
Then('the workspace and its runs keep the account {string} and no test key', async ({ e2e }, name) => {
  const workspace = path.join(e2e.scratch, 'workspace');
  expect(fs.existsSync(path.join(workspace, 'runs')), 'the runs folder is searched too').toBe(true);
  expect(filesWith(workspace, name)).toContain(path.join(workspace, 'accounts', 'config.json'));
  expect(filesWith(workspace, TEST_KEY), 'the files that hold the test key').toEqual([]);
});
