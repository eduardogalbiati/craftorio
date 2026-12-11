// Steps of features/39-73-local-backlog-states.feature: the Backlog and the Roadmap of a project with no repository
// (#39: no sync line, no platform, a local description; the issue run names no platform) and its state after a local
// merge (#73: no push status, a closed local issue listed as closed). Opening the screens, the language and the
// project are app.steps.js's and settings-language.steps.js's; "the open screen does not say" is
// project-without-remote.steps.js's; the Start panel and the run are fronts/build's run.steps.js's.
//
// What the screens expose (the renderer's contract for these steps):
// - data-testid="backlog-description" (NEW): the text under the page's title, on the Backlog and the Roadmap;
// - data-testid="backlog-platform" / "backlog-platform-select" (exist): hidden for a project with no repository;
// - data-testid="backlog-issue", "backlog-state-open" / "backlog-state-closed" (exist): the list and its state chips;
// - data-testid="input-pill" (exists): the run's choices;
// - data-testid="issue-type-picker" (NEW, #277): New issue's type picker, in the New issue drawer since #403
//   (35-local-backlog.feature); the New issue drawer itself: see "New issue (#403)" below;
// - data-testid="backlog-issue-state" (NEW, #404): a row's state as text ("Open", "Closed", "Archived") beside its colour;
// - data-testid="backlog-list-header" (NEW, #404, or a role columnheader): the list's column headers ("Updated");
// - data-testid="backlog-epics-help" (NEW, #404): the Epics view's help (a local project's names no git platform).
//
// e2e budget (#404): backlog-local's stepDefinitions went 82 -> 90 (+8). Six phrases of this file no step said in other
// words: "the Backlog tabs read {string}" (tab counts), "the local backlog list has the column {string}, not repeated
// on its rows", "the row of the issue {string} shows its title once, inside the list's width", "the issue {string}
// shows the state {string}", "the Epics help speaks of the local backlog and names no git platform", "the Backlog
// offers {string} once" (an exact count of one button); plus two definitions this suite now uses from other files:
// "I open the Epics view" (backlog.steps.js) and "the app is open in {string} at its minimum window size"
// (narrow-panels.steps.js, the row at the 1100px minimum width). No existing step checks a count, a column header, a
// row's state text or the Epics help, and merging them into one parameterised step would mix unrelated checks.
//
// The project is written in the scratch workspace with the engine's own domain functions, then the app reloads to read
// the project list again (as app.steps.js addProject). Its folder is no git repository, so the app never refreshes the
// cached push status (<id>.local.json) this scenario seeds.

const fs = require('fs');
const path = require('path');
const { expect } = require('@playwright/test');
const { Given, When, Then } = require('./fixtures');
const workflows = require('../support/workflows');

const LOAD_TIMEOUT = 30000;
const root = path.join(__dirname, '..', '..');
const engine = (...parts) => require(path.join(root, 'packages', 'engine', ...parts));

const openScreen = (page) => page.getByRole('main').filter({ visible: true }).first();
const listed = (page, title) => page.getByTestId('backlog-issue').filter({ visible: true, hasText: title });

// ---- the workspace -----------------------------------------------------------------------------------

async function addLocalProject(e2e, name, seed) {
  const projects = engine('domains', 'project', 'projects');
  const ws = engine('domains', 'workspace', 'workspace').setupWorkspace(path.join(e2e.scratch, 'workspace'), { persist: false });
  const project = await projects.createProject(ws.projects, { name, description: 'A project with no repository (simulated data)' });
  expect(project.repo || null, 'the project has no repository').toBe(null);
  fs.mkdirSync(ws.backlog, { recursive: true });
  seed({ ws, project, local: engine('domains', 'backlog', 'local-backlog') });
  await e2e.window.reload();
  await e2e.window.waitForLoadState('domcontentloaded');
}

Given('the workspace has a project {string} with no repository and the open local issue {string}', async ({ e2e }, name, title) => {
  await addLocalProject(e2e, name, ({ ws, project, local }) => local.createLocalIssue(ws.backlog, project.id, { title }));
});

Given('the workspace has a project {string} with no repository, the closed local issue {string} and the open local issue {string} whose run merged locally', async ({ e2e }, name, closedTitle, openTitle) => {
  await addLocalProject(e2e, name, ({ ws, project, local }) => {
    const closed = local.createLocalIssue(ws.backlog, project.id, { title: closedTitle });
    local.closeLocalIssue(ws.backlog, project.id, closed.number);
    const open = local.createLocalIssue(ws.backlog, project.id, { title: openTitle });
    const merges = [[closed, 'abfcdf6000000000000000000000000000000001'], [open, 'abfcdf6000000000000000000000000000000002']];
    merges.forEach(([issue, commit], i) => {
      const runId = `20261125-07310${i}-local073${i}`;
      const dir = path.join(ws.runs, runId);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'summary.json'), JSON.stringify({
        run_id: runId, workflow: workflows.FEATURE.name, project_id: project.id, status: 'success', mock: false,
        started_at: `2026-11-25T07:3${i}:01.000Z`, finished_at: `2026-11-25T07:4${i}:01.000Z`, duration_ms: 600000,
        issues: [{ number: issue.number, url: '', title: issue.title }], inputs: {}, sessions: [],
        local_merge: { branch: `feat/local-${i}`, base: 'main', commit },
      }, null, 2));
    });
    fs.writeFileSync(path.join(ws.backlog, `${project.id}.local.json`), JSON.stringify({
      base: 'main', ahead: 0, behind: 0, commits: [], issues: [], fetchError: null,
      error: 'origin/main not found: nothing to compare the local main with.', checkedAt: new Date().toISOString(),
    }, null, 2));
  });
});

// ---- the Backlog and the Roadmap ---------------------------------------------------------------------

Then('the local backlog lists the issue {string}', async ({ e2e }, title) => {
  await expect(listed(e2e.window, title).first()).toBeVisible({ timeout: LOAD_TIMEOUT });
});

Then('the local backlog counts {int} open issue(s) and {int} closed issue(s)', async ({ e2e }, open, closed) => {
  await expect(e2e.window.getByTestId('backlog-state-open')).toHaveText(new RegExp(`\\D${open}$`), { timeout: LOAD_TIMEOUT });
  await expect(e2e.window.getByTestId('backlog-state-closed')).toHaveText(new RegExp(`\\D${closed}$`));
});

When('I show the closed issues of the local backlog', async ({ e2e }) => {
  await e2e.window.getByTestId('backlog-state-closed').click();
});

Then('the open screen says {string}', async ({ e2e }, text) => {
  await expect(openScreen(e2e.window)).toContainText(text, { timeout: LOAD_TIMEOUT });
});

// the description says where the issues are, and nothing about a sync or a git platform
Then('the page is described as kept in the workspace', async ({ e2e }) => {
  const description = e2e.window.getByTestId('backlog-description').filter({ visible: true });
  await expect(description).toContainText(/workspace/i, { timeout: LOAD_TIMEOUT });
  await expect(description).not.toContainText(/sync|sincroniz|git platform|plataforma git/i);
});

// 1969 in the time zones behind UTC, 1970 in the others
Then('the page shows no sync date and no unfilled placeholder', async ({ e2e }) => {
  const screen = openScreen(e2e.window);
  await expect(screen).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(screen).not.toContainText(/\b(1969|1970)\b|\{\w+\}/);
  await expect(screen).not.toContainText(/Synced |Sincronizado /);
});

Then('the page offers no git platform', async ({ e2e }) => {
  const page = e2e.window;
  await expect(openScreen(page)).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(page.getByTestId('backlog-platform-select').filter({ visible: true })).toHaveCount(0);
  await expect(page.getByTestId('backlog-platform').filter({ visible: true })).toHaveCount(0);
});

// ---- the rows, the tabs and the Epics view (#404) ----------------------------------------------------

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// e.g. "Issues · 1 | Epics · 0": each tab, in order, reads its label and its count
Then('the Backlog tabs read {string}', async ({ e2e }, labels) => {
  const tabs = e2e.window.getByRole('tab').filter({ visible: true });
  for (const label of labels.split('|').map((s) => s.trim()).filter(Boolean)) {
    const pattern = new RegExp(`^\\s*${escape(label).replace(/\s*·\s*/g, '\\s*·\\s*')}\\s*$`);
    await expect(tabs.filter({ hasText: pattern }), `a tab reads "${label}"`).toHaveCount(1, { timeout: LOAD_TIMEOUT });
  }
});

// the label (e.g. "Updated") is a header of the list once, no longer repeated on every row
Then('the local backlog list has the column {string}, not repeated on its rows', async ({ e2e }, name) => {
  const page = e2e.window;
  const header = page.getByRole('columnheader', { name, exact: true })
    .or(page.getByTestId('backlog-list-header').getByText(name, { exact: true })).filter({ visible: true });
  await expect(header.first()).toBeVisible({ timeout: LOAD_TIMEOUT });
  const rows = page.getByTestId('backlog-list').getByTestId('backlog-issue').filter({ visible: true });
  await expect(rows.first()).toBeVisible();
  for (const row of await rows.all()) await expect(row).not.toContainText(name);
});

// the row shows the issue's full title once (the run chip beside it holds only the run's state and step), and the
// row stays inside the list's width (no horizontal overflow: the title wraps), also at the window's minimum width
Then('the row of the issue {string} shows its title once, inside the list\'s width', async ({ e2e }, title) => {
  const page = e2e.window;
  const row = listed(page, title).first();
  await expect(row).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect.poll(async () => (await row.innerText()).split(title).length - 1).toBe(1);
  const overflow = await row.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow, 'the row has no horizontal overflow').toBeLessThanOrEqual(1);
  const list = await page.getByTestId('backlog-list').filter({ visible: true }).first().boundingBox();
  const box = await row.boundingBox();
  expect(Math.round(box.x + box.width), 'the row ends inside the list').toBeLessThanOrEqual(Math.round(list.x + list.width) + 1);
});

// the state as text ("Open", "Closed", "Archived"), not only its colour
Then('the issue {string} shows the state {string}', async ({ e2e }, title, state) => {
  const row = listed(e2e.window, title).first();
  await expect(row).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(row.getByTestId('backlog-issue-state')).toHaveText(state);
});

// a local project's Epics help speaks of the local backlog (the word "local" or "workspace") and names no git
// platform; it promises no particular way of saving an epic (the engine has no local epic record of its own)
Then('the Epics help speaks of the local backlog and names no git platform', async ({ e2e }) => {
  const help = e2e.window.getByTestId('backlog-epics-help').filter({ visible: true });
  await expect(help).toContainText(/local|workspace/i, { timeout: LOAD_TIMEOUT });
  await expect(help).not.toContainText(/GitHub|GitLab|Bitbucket|sub-issue/i);
});

// one button of the label on the screen (e.g. "Organize into epics…" only in the empty state)
Then('the Backlog offers {string} once', async ({ e2e }, name) => {
  const buttons = e2e.window.getByRole('button', { name, exact: true }).filter({ visible: true });
  await expect(buttons.first()).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(buttons).toHaveCount(1);
});

// ---- New issue (#403) ------------------------------------------------------------------------------------
//
// #403: the Backlog's "New issue" is its primary button (class "primary", the convention of
// workflows-are-code.steps.js and roadmap.steps.js) and opens its own drawer, no longer the Start panel: a
// role="dialog" whose heading is its title ("New issue") and which names the project and the backlog kind
// ("in garden-log · local backlog"), a field with a visible <label> ("What needs to be done?"), the type as radios
// (data-testid="issue-type-picker", Feature / Fix / Other), "Breaks compatibility", a collapsed "How the issue is
// created" section, ONE primary button ("Create issue", class "primary"), "Create and write another" and Cancel.
// "Create issue" starts the issue workflow's run as the Start panel did (in simulation here: the app runs with
// CRAFTORIO_SIMULATION_ONLY=1, and a run started from the app then is a simulated one, as state.simulationOnly makes
// the Backlog's other runs) and opens it, so the run's review steps (local-backlog-simulation.steps.js) follow.
//
// e2e budget (#403): backlog-local's stepDefinitions went 90 -> 91 (+1). The suite no longer uses "the Start panel
// opens on the workflow {string}", "I start the issue run in simulation with the request {string}", "I write the
// request {string} in the Start panel", "the Start panel offers the checkbox {string}, unticked" and "the Backlog
// offers {string}, enabled" (the old Start panel path of New issue, -5); it uses six new ones: "the Backlog's primary
// button is {string}", "the {string} drawer opens, naming {string}", "the {string} drawer has a single primary button
// {string}", "I write {string} in the {string} field of the {string} drawer" (it also checks the field's visible
// label), "I click {string} in the {string} drawer" and "the {string} drawer offers the checkbox {string}, unticked".
// No step said "primary", "a drawer by its title" or "a field by its label" in other words, and the field check is
// already merged into the writing step.

const drawer = (page, title) => page.getByRole('dialog').filter({ visible: true })
  .filter({ has: page.getByRole('heading', { name: title, exact: true }) }).first();

// the button is the Backlog's only primary one, enabled
Then("the Backlog's primary button is {string}", async ({ e2e }, name) => {
  const page = e2e.window;
  const button = openScreen(page).getByRole('button', { name, exact: true }).filter({ visible: true });
  await expect(button).toHaveCount(1, { timeout: LOAD_TIMEOUT });
  await expect(button).toBeEnabled({ timeout: LOAD_TIMEOUT });
  await expect(button).toHaveClass(/\bprimary\b/);
  const primaries = await openScreen(page).getByRole('button').filter({ visible: true })
    .evaluateAll((els) => els.filter((el) => el.classList.contains('primary')).map((el) => el.textContent.trim()));
  expect(primaries, "the Backlog's primary buttons").toEqual([name]);
});

// the drawer is a dialog titled `title`, which says `where` (the project and the backlog kind), and not the Start panel
Then('the {string} drawer opens, naming {string}', async ({ e2e }, title, where) => {
  const page = e2e.window;
  const dialog = drawer(page, title);
  await expect(dialog).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(dialog).toContainText(where);
  await expect(page.getByTestId('start-workflow').filter({ visible: true }), 'the Start panel is not open').toHaveCount(0);
});

// the drawer's only primary button is the one named `name`; the others (Cancel, …) are secondary
Then('the {string} drawer has a single primary button {string}', async ({ e2e }, title, name) => {
  const dialog = drawer(e2e.window, title);
  await expect(dialog).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(dialog.getByRole('button', { name, exact: true })).toHaveClass(/\bprimary\b/);
  const primaries = await dialog.getByRole('button').filter({ visible: true })
    .evaluateAll((els) => els.filter((el) => el.classList.contains('primary')).map((el) => el.textContent.trim()));
  expect(primaries, `the primary buttons of the "${title}" drawer`).toEqual([name]);
});

// the field is named by a <label> shown in the drawer (not a placeholder or an aria-label alone), and the text is
// typed as a person types it, so the drawer can suggest the issue's type from it (#277)
When('I write {string} in the {string} field of the {string} drawer', async ({ e2e }, text, label, title) => {
  const dialog = drawer(e2e.window, title);
  await expect(dialog).toBeVisible({ timeout: LOAD_TIMEOUT });
  const field = dialog.getByLabel(label, { exact: true });
  await expect(field).toBeEditable({ timeout: LOAD_TIMEOUT });
  const labels = await field.evaluate((el) => [...(el.labels || [])].map((l) => l.innerText.trim()));
  expect(labels, `the field "${label}" has a <label>`).toContain(label);
  await expect(dialog.getByText(label, { exact: true }).first(), 'the label is visible').toBeVisible();
  await field.fill('');
  await field.pressSequentially(text);
});

When('I click {string} in the {string} drawer', async ({ e2e }, name, title) => {
  const button = drawer(e2e.window, title).getByRole('button', { name, exact: true });
  await expect(button).toBeEnabled({ timeout: LOAD_TIMEOUT });
  await button.click();
});

// #277: New issue's "what is this issue?" picker (data-testid="issue-type-picker", a select or a radiogroup):
// each type of the comma-separated list is an option (its text holds the type id, beside its plain name and
// meaning), and `chosen` is the one selected (the suggestion from the request)
Then('the issue type picker offers {string}, with {string} selected', async ({ e2e }, types, chosen) => {
  const picker = e2e.window.getByTestId('issue-type-picker').filter({ visible: true }).first();
  await expect(picker).toBeVisible({ timeout: LOAD_TIMEOUT });
  // each option as [its value, its text]: the value may be the id ("fix", "type:fix") and the text its plain name
  const read = () => picker.evaluate((el) => [...el.querySelectorAll('option, [role="radio"], input[type="radio"]')].map((o) => ({
    value: o.value || o.dataset.type || '',
    text: `${o.textContent || ''} ${o.getAttribute('aria-label') || ''} ${o.closest('label')?.textContent || ''}`,
    checked: !!(o.selected || o.checked || o.getAttribute('aria-checked') === 'true'),
  })));
  const is = (o, t) => o.value === t || o.value === `type:${t}` || new RegExp(`\\b${t}\\b`).test(o.text);
  const offered = await read();
  for (const t of types.split(',').map((s) => s.trim()).filter(Boolean)) {
    expect(offered.some((o) => is(o, t)), `the type "${t}" is offered (${offered.map((o) => o.value || o.text.trim()).join(', ')})`).toBe(true);
  }
  await expect.poll(async () => (await read()).filter((o) => o.checked).some((o) => is(o, chosen)), { timeout: LOAD_TIMEOUT }).toBe(true);
});

// #288, #403: a checkbox of the drawer by its label, offered unticked and enabled, e.g. New issue's "Breaks
// compatibility" (data-testid="issue-breaking-checkbox", role checkbox)
Then('the {string} drawer offers the checkbox {string}, unticked', async ({ e2e }, title, label) => {
  const box = drawer(e2e.window, title).getByRole('checkbox', { name: label, exact: true });
  await expect(box).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(box).toBeEnabled();
  await expect(box).not.toBeChecked();
});

// checked once the run's other choices are drawn ("the run shows the pill …" before it)
Then('the run shows no input pill {string}', async ({ e2e }, label) => {
  const pills = e2e.window.getByTestId('input-pill').filter({ visible: true });
  await expect(pills.first()).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(pills.filter({ hasText: `${label}:` })).toHaveCount(0);
});
