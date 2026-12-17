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
