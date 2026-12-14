// Steps of fronts/ai/features/nightwatch.feature (#239): the Night watch screen's permissions (what the
// Oracle may do without asking), ticked, saved and found again; #278: Self-healing, its switch in
// Settings › Execution › Oracle and what the Night watch screen shows of it; #279: the "Apply merged
// fixes to this app" row under it; #335: a step whose cost or minutes regress, in Home's morning
// summary; #337: the turn-on form's "Limits tonight" group and the active limits. Locators are roles and data-testid
// only (skills/ui-conventions).

const fs = require('fs');
const path = require('path');
const { expect } = require('@playwright/test');
const { Given, When, Then } = require('../../../../features/steps/fixtures');

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// the "What the Oracle may do without asking" card
const permissions = (page) => page.getByTestId('nw-permissions');
// a permission's checkbox: its label wraps the permission's name, what it does and its undo
const permission = (page, name) => permissions(page).getByRole('checkbox', { name: new RegExp(`^\\s*${escapeRe(name)}`) });

When('I tick the permission {string}', async ({ e2e }, name) => {
  const box = permission(e2e.window, name);
  await expect(box).not.toBeChecked();
  // the card re-renders on every change: click, then check the new state
  await box.click();
  await expect(permission(e2e.window, name)).toBeChecked();
});

When('I untick every permission', async ({ e2e }) => {
  const card = permissions(e2e.window);
  await expect(card.getByRole('checkbox').first()).toBeVisible();
  const ticked = card.getByRole('checkbox', { checked: true });
  for (let left = await ticked.count(); left > 0; left -= 1) {
    await ticked.first().click();
    await expect(ticked).toHaveCount(left - 1);
  }
});

When('I save the permissions', async ({ e2e }) => {
  const save = permissions(e2e.window).getByRole('button', { name: 'Save', exact: true });
  await save.click();
  await expect(save).toBeHidden();
});

Then('the permissions show when they were saved', async ({ e2e }) => {
  await expect(permissions(e2e.window).getByText(/Saved \d/)).toBeVisible();
});

// "is ticked" / "is not ticked" in one definition (#560 kept the night-watch suite's step budget at 48)
Then(/^the permission "([^"]*)" is (ticked|not ticked)$/, async ({ e2e }, name, state) => {
  await expect(permission(e2e.window, name)).toBeVisible();
  if (state === 'ticked') await expect(permission(e2e.window, name)).toBeChecked();
  else await expect(permission(e2e.window, name)).not.toBeChecked();
});

// #87: what a permission does, the line under its name in the checklist. New test ids: data-testid="nw-perm"
// on each permission's row (its <label>) and data-testid="nw-perm-help" on its "what it does" line
Then('the help of the permission {string} mentions {string}', async ({ e2e }, name, text) => {
  // `has` is matched inside each row: it must be relative to the row, not rooted at the card
  const row = permissions(e2e.window).getByTestId('nw-perm').filter({ has: e2e.window.getByRole('checkbox', { name: new RegExp(`^\\s*${escapeRe(name)}`) }) });
  await expect(row.getByTestId('nw-perm-help')).toContainText(new RegExp(escapeRe(text), 'i'));
  // #411: the description and its Undo show in full
  await expectNotCut(row, name);
});

Then('no permission is ticked', async ({ e2e }) => {
  const card = permissions(e2e.window);
  await expect(card.getByRole('checkbox').first()).toBeVisible();
  await expect(card.getByRole('checkbox', { checked: true })).toHaveCount(0);
});

// ---- Self-healing (#278) -------------------------------------------------------------------------------
// Settings › Execution › Oracle's first row: data-testid="oracle-self-healing" (the switch, a
// checkbox, saved on change like the rest of the tab) and data-testid="self-healing-permissions"
// ("What it may do alone (n of 10) ›", opens the Night watch's permissions checklist, nw-permissions).
// The Night watch screen: data-testid="nightwatch-switch" (the watch's switch, a checkbox) and
// data-testid="nightwatch-self-healing" ("Self-healing is on", in place of "On until hh:mm");
// data-testid="nw-never-allowed" holds the never-allowed items, locked (no checkbox that can be ticked).

const selfHealing = (page) => page.getByTestId('oracle-self-healing');
const watchSwitch = (page) => page.getByTestId('nightwatch-switch');

When('I turn Self-healing {word}', async ({ e2e }, state) => {
  const box = selfHealing(e2e.window);
  await expect(box).toBeEnabled();
  await box.setChecked(state === 'on');
  await expect(box).toBeChecked({ checked: state === 'on' });
});

Then('Self-healing is {word}', async ({ e2e }, state) => {
  await expect(selfHealing(e2e.window)).toBeChecked({ checked: state === 'on' });
});

When('I open what Self-healing may do alone', async ({ e2e }) => {
  const link = e2e.window.getByTestId('self-healing-permissions');
  await expect(link).toHaveText(/What it may do alone/);
  await link.click();
});

Then('the permissions checklist is shown', async ({ e2e }) => {
  await expect(permissions(e2e.window)).toBeVisible();
  await expect(permissions(e2e.window).getByRole('checkbox').first()).toBeVisible();
});

Then('the never-allowed item {string} is shown locked', async ({ e2e }, name) => {
  const card = permissions(e2e.window);
  await expect(card.getByTestId('nw-never-allowed').getByText(name, { exact: false })).toBeVisible();
  // locked: the checklist offers no checkbox for it that could be ticked
  await expect(card.getByRole('checkbox', { name: new RegExp(`^\s*${escapeRe(name)}`), disabled: false })).toHaveCount(0);
});

Then('the Night watch says {string}', async ({ e2e }, text) => {
  await expect(e2e.window.getByTestId('nightwatch-self-healing')).toHaveText(new RegExp(escapeRe(text)));
});

Then('the Night watch does not say {string}', async ({ e2e }, text) => {
  await expect(watchSwitch(e2e.window)).toBeAttached();
  await expect(e2e.window.getByTestId('nightwatch-self-healing').filter({ hasText: text })).toHaveCount(0);
});

Then('the Night watch shows no end time', async ({ e2e }) => {
  await expect(watchSwitch(e2e.window)).toBeChecked();
  await expect(e2e.window.getByText(/On until \d/)).toHaveCount(0);
});

// #411: off, the status block shows the end time before anything is ticked
Then('the Night watch is off', async ({ e2e }) => {
  await expect(watchSwitch(e2e.window)).not.toBeChecked();
  await expectStatusBlock(e2e.window);
});

// ---- Self-healing applies merged fixes to the app (#279) ---------------------------------------------
// Under the Self-healing row: data-testid="app-update-row" (the row), data-testid="app-update-switch"
// (its checkbox, accessible name "Apply merged fixes to this app"), data-testid="app-update-reason"
// (why it is disabled: "the packaged app updates with a new install" or "no project of this workspace
// is this app's repository"), data-testid="app-update-source" (the source line, only when it applies).

const appUpdateRow = (page) => page.getByTestId('app-update-row');

// Seed a completed watch for the supervisor's report scenario.
const HOUR = 3600000;
Given('the Night watch ended {int} hours ago', async ({ e2e }, hours) => {
  const end = Date.now() - hours * HOUR;
  const startedAt = new Date(end - 8 * HOUR).toISOString();
  const until = new Date(end).toISOString();
  const dir = path.join(e2e.scratch, 'workspace', 'oracle');
  const lines = [
    { ts: startedAt, type: 'oracle.watch', on: true, until, startedAt, by: 'owner' },
    { ts: until, type: 'oracle.watch', on: false, until, startedAt, by: 'owner' },
  ];
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(path.join(dir, 'night-log.jsonl'), `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`);
});

Then('the {string} switch is disabled', async ({ e2e }, name) => {
  // a switch is a checkbox named by its label (aria-label)
  const box = e2e.window.getByRole('checkbox', { name, exact: true });
  await expect(box).toBeVisible();
  await expect(box).toBeDisabled();
  await expect(box).not.toBeChecked();
});

Then('applying merged fixes to the app says {string}', async ({ e2e }, text) => {
  await expect(appUpdateRow(e2e.window).getByTestId('app-update-reason')).toContainText(text);
});

Then('applying merged fixes to the app names no source', async ({ e2e }) => {
  await expect(appUpdateRow(e2e.window)).toBeVisible();
  await expect(appUpdateRow(e2e.window).getByTestId('app-update-source')).toHaveCount(0);
});

// ---- Limits tonight (#337) -------------------------------------------------------------------------------
// The turn-on form (shown once the watch's switch is ticked) holds data-testid="nw-limits" (the group):
// "nw-limits-expand" (the "Expand all limits" switch, a checkbox), "nw-limits-multiplier" (a select,
// option values 1.5 / 2 / 3), "nw-limits-customize" (one row per limit: nw-limits-row-context / -cost /
// -duration / -turns / -budget), "nw-limits-summary" (off: "Runs keep each workflow's limits"; on:
// "×2 tonight: context …, turns ×2; nightly budget US$ …"), "nw-limits-warning" (no nightly budget).
// While the watch is on, data-testid="nw-active-limits" shows the limits in force.

const limits = (page) => page.getByTestId('nw-limits');
const expandAll = (page) => limits(page).getByTestId('nw-limits-expand');

// #411: the turn-on controls may already show with the watch off (the status block); the switch is
// ticked only when the limits group is not shown yet
When('I start turning the Night watch on', async ({ e2e }) => {
  const sw = watchSwitch(e2e.window);
  await expect(sw).toBeEnabled();
  await expect(sw).not.toBeChecked();
  await expect(e2e.window.getByTestId('nw-permissions')).toBeVisible();
  if (!await limits(e2e.window).isVisible()) await sw.click();
  await expect(limits(e2e.window)).toBeVisible();
});

// `factor` as the owner reads it: "×1.5", "×2" or "×3" (the select's option values are the numbers)
When('I expand all limits to {string}', async ({ e2e }, factor) => {
  await expandAll(e2e.window).setChecked(true);
  await expect(expandAll(e2e.window)).toBeChecked();
  const select = limits(e2e.window).getByTestId('nw-limits-multiplier');
  await select.selectOption(factor.replace(/^×/, ''));
  await expect(select).toHaveValue(factor.replace(/^×/, ''));
});

// #411: the primary action of the status block, data-testid="nw-turn-on" ("Turn the night watch on")
When('I confirm turning the Night watch on', async ({ e2e }) => {
  await turnOn(e2e.window).click();
  await expect(watchSwitch(e2e.window)).toBeChecked();
  await expect(e2e.window.getByText(/On until \d/)).toBeVisible();
});

Then('the limits switch {string} is off', async ({ e2e }, name) => {
  const box = expandAll(e2e.window);
  await expect(box).toHaveAccessibleName(new RegExp(escapeRe(name)));
  await expect(box).not.toBeChecked();
});

Then('the limits tonight say {string}', async ({ e2e }, text) => {
  await expect(limits(e2e.window).getByTestId('nw-limits-summary')).toContainText(text);
});

Then('the limits tonight do not say {string}', async ({ e2e }, text) => {
  const summary = limits(e2e.window).getByTestId('nw-limits-summary');
  await expect(summary).toBeVisible();
  await expect(summary).not.toContainText(text);
});

Then('the limits tonight warn {string}', async ({ e2e }, text) => {
  await expect(limits(e2e.window).getByTestId('nw-limits-warning')).toHaveText(new RegExp(escapeRe(text)));
});

Then('the Night watch shows the active limits {string}', async ({ e2e }, text) => {
  await expect(e2e.window.getByTestId('nw-active-limits')).toContainText(text);
});

// ---- End time first, permission texts in full (#411) ------------------------------------------------------
// With the watch off, the status block data-testid="nw-status" shows before anything is ticked:
// "nw-until" (the "On until" datetime-local field, prefilled with the default end), "nw-until-preset"
// ("In 8 h"), "nw-turn-on" (the primary action "Turn the night watch on") and "nw-until-error" (the
// error under the field). A permission's row (nw-perm) holds "nw-perm-help" (what it does) and
// "nw-perm-undo" (its Undo), both wrapping in full.

const status = (page) => page.getByTestId('nw-status');
const endTime = (page) => status(page).getByTestId('nw-until');
const turnOn = (page) => status(page).getByTestId('nw-turn-on');

// The suite's step budget stays at 48 (test/e2e-journeys-220.test.js never lets it rise): the status
// block's checks live in "the Night watch is off" and the full-text checks in "the help of the
// permission … mentions …"; turning on with a past end time is one step that also checks the error.

// the watch off: the status block shows the end time, prefilled, before anything is ticked
async function expectStatusBlock(page) {
  await expect(status(page)).toContainText('On until');
  await expect(endTime(page)).toBeVisible();
  await expect(endTime(page)).toHaveValue(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);
  await expect(status(page).getByTestId('nw-until-preset')).toHaveText('In 8 h');
  await expect(turnOn(page)).toHaveText('Turn the night watch on');
}

// in full: nothing cut with "…" (no ellipsis, the text wraps instead of overflowing its box)
async function expectNotCut(row, name) {
  for (const id of ['nw-perm-help', 'nw-perm-undo']) {
    const line = row.getByTestId(id);
    await expect(line).toBeVisible();
    const cut = await line.evaluate((el) => {
      const s = getComputedStyle(el);
      return { ellipsis: s.textOverflow === 'ellipsis', nowrap: s.whiteSpace === 'nowrap', overflows: el.scrollWidth > el.clientWidth + 1 };
    });
    expect(cut, `${id} of "${name}" is cut`).toEqual({ ellipsis: false, nowrap: false, overflows: false });
  }
}

// two days back on this machine's clock: in the past whatever time zone the app is set to; the watch
// stays off: the error under the field, no "On until hh:mm" headline
Then('turning the Night watch on with an end time in the past says {string}', async ({ e2e }, text) => {
  const d = new Date(Date.now() - 48 * 3600e3);
  const p = (n) => String(n).padStart(2, '0');
  const value = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  await endTime(e2e.window).fill(value);
  await expect(endTime(e2e.window)).toHaveValue(value);
  await turnOn(e2e.window).click();
  await expect(status(e2e.window).getByTestId('nw-until-error')).toContainText(text);
  await expect(endTime(e2e.window)).toBeVisible();
  await expect(e2e.window.getByText(/On until \d/)).toHaveCount(0);
});
