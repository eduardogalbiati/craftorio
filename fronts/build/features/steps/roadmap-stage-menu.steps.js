// Steps of fronts/build/features/roadmap.feature's #748 and #131 scenarios (#131 at the end): a stage's ⋮ menu that opens at once,
// in place (the roadmap not drawn again, the page not moved), its entries in groups divided by lines, no
// explanation line inside it, and its last entry "Remove from roadmap" (asks first, naming the stage and
// its items; refused while one of its items runs or waits at a gate). Seeds through the demo workspace's
// roadmap and backlog files, as roadmap.steps.js and backlog-archive.steps.js do (the app follows them).
// Locators are roles and data-testid only (skills/ui-conventions). Also #210 at the end: a release block's ⋮ menu.
//
// What the screen exposes (the renderer's contract for these steps; new for #748):
// - the stage's ⋮ button: data-testid="roadmap-stage-menu" (exists, #282), accessible name "Stage actions".
// - its menu: the ui-kit's shared menu, role="menu", entries role="menuitem" (their accessible name is
//   the label, icons aria-hidden), groups divided by role="separator"; no text outside the entries.
// - a refused entry: aria-disabled="true", its reason only in its tooltip (a title, or the app's
//   tooltip card role="tooltip" on hover), never on a line in the menu.
// - "Remove from roadmap": data-testid="roadmap-stage-remove", the last entry, a danger entry
//   (data-tone="danger" or a `danger` class); it asks first in the confirm modal (data-testid=
//   "confirm-modal", exists) "Remove stage N and its M items from the roadmap?", button "Remove".
// - the scrolling list is whichever ancestor of the stages scrolls (or the document).

const fs = require('fs');
const path = require('path');
const { expect } = require('@playwright/test');
const { Given, When, Then } = require('../../../../features/steps/fixtures');
const { scrollTo } = require('../../../../features/support/scroll-to');

const LOAD_TIMEOUT = 30000;
// "at once": the menu shows within this, not after a redraw of a long roadmap
const AT_ONCE = 1000;

const stage = (page, n) => page.getByTestId('roadmap-stage').filter({ hasText: new RegExp(`\\bStage ${n}\\b`) }).first();
const stageMenuButton = (page, n) => stage(page, n).getByRole('button', { name: 'Stage actions', exact: true });
const stageMenu = (page) => page.getByRole('menu').filter({ visible: true }).first();
const confirmModal = (page) => page.getByTestId('confirm-modal');

// ---- the demo workspace's files, edited before the screen opens ---------------------------------------

const roadmapFile = (e2e) => path.join(e2e.scratch, 'workspace', 'backlog', `${e2e.project.id}.roadmap.json`);
const backlogFile = (e2e) => path.join(e2e.scratch, 'workspace', 'backlog', `${e2e.project.id}.json`);
function editRoadmap(e2e, fn) {
  const file = roadmapFile(e2e);
  const r = JSON.parse(fs.readFileSync(file, 'utf8'));
  fn(r);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ ...r, updatedAt: new Date().toISOString() }, null, 2));
  fs.renameSync(tmp, file);
}
// a planned item of the demo roadmap as the model (its workflow and inputs), on the given issue
function plannedItem(r, id, issue) {
  const model = r.stages.flatMap((s) => s.items).find((x) => x.status === 'planned' && !x.runId && !x.error);
  expect(model, 'a planned item in the demo roadmap').toBeTruthy();
  const base = JSON.parse(JSON.stringify(model));
  for (const k of ['issues', 'reason', 'modeReason', 'origin', 'cost']) delete base[k];
  return { ...base, id, ...issue, issues: [issue], status: 'planned', runId: null, runs: [], error: null };
}

// `count` planned stages after the demo's 5, one item each (issues #7001…, made up): stages 6 to 5 + count
Given('the roadmap ends with {int} planned stages of one item each', async ({ e2e }, count) => {
  editRoadmap(e2e, (r) => {
    for (let k = 0; k < count; k += 1) {
      const number = 7001 + k;
      const issue = { number, url: `https://github.com/example/demo-app/issues/${number}`, title: `Long roadmap item ${number}`, body: '', knownPullRequests: [] };
      r.stages.push({ id: `stage-long-${number}`, name: `Long stage ${k + 1}`, note: '', items: [plannedItem(r, `long-${number}`, issue)] });
    }
  });
});

// a last planned stage named `name`, one item per backlog issue (the issues must be in the backlog)
Given('the roadmap ends with a planned stage {string} holding the issues {string} and {string}', async ({ e2e }, name, a, b) => {
  const backlog = JSON.parse(fs.readFileSync(backlogFile(e2e), 'utf8'));
  const issues = [a, b].map((title) => {
    const i = backlog.issues.find((x) => x.title === title);
    expect(i, `the backlog issue "${title}"`).toBeTruthy();
    return { number: i.number, url: i.url, title: i.title, body: i.body || '', knownPullRequests: [] };
  });
  editRoadmap(e2e, (r) => {
    r.stages.push({ id: 'stage-748-remove', name, note: '', items: issues.map((issue) => plannedItem(r, `remove-748-${issue.number}`, issue)) });
  });
});

// ---- the long roadmap: scroll to a stage, note the page, open its menu --------------------------------

// brings more stages in (infinite scroll, #268) until stage n is there, then its ⋮ button into view
When('I scroll the roadmap down to stage {int}', async ({ e2e }, n) => {
  const page = e2e.window;
  const stages = page.getByTestId('roadmap-stage');
  await expect(stages.first()).toBeVisible({ timeout: LOAD_TIMEOUT });
  const target = stage(page, n);
  for (let round = 0; round < 80 && !(await target.count()); round += 1) {
    const count = await stages.count();
    await scrollTo(stages.last());
    await expect.poll(() => stages.count(), { timeout: 3000 }).toBeGreaterThan(count).catch(() => {});
  }
  await expect(target).toBeAttached({ timeout: LOAD_TIMEOUT });
  // the roadmap redraws on its runs' events (a stage that starts): scroll again when the button was replaced
  await expect(async () => {
    await stageMenuButton(page, n).scrollIntoViewIfNeeded({ timeout: 2000 });
    await expect(stageMenuButton(page, n)).toBeInViewport({ timeout: 2000 });
  }).toPass({ timeout: LOAD_TIMEOUT });
});

// marks the stage's element and its cards (a property on the DOM nodes, nothing in the app: an element
// drawn again loses it) and records the scrolling list's scrollTop and the stage's top on the screen
When("I note the roadmap's scroll position and where stage {int} is on the screen", async ({ e2e }, n) => {
  const page = e2e.window;
  await expect(stage(page, n)).toBeInViewport({ timeout: LOAD_TIMEOUT });
  const noted = await stage(page, n).evaluate((el) => {
    const scrolls = (x) => x.scrollTop > 0 && x.scrollHeight > x.clientHeight;
    let box = el.parentElement;
    while (box && !scrolls(box)) box = box.parentElement;
    const scroller = box || document.scrollingElement;
    window.e2eScroller748 = scroller;
    el.e2eNoted748 = true;
    for (const card of el.querySelectorAll('[data-testid="roadmap-item"]')) card.e2eNoted748 = true;
    return { scrollTop: scroller.scrollTop, top: el.getBoundingClientRect().top };
  });
  expect(noted.scrollTop, 'the roadmap is scrolled down to the stage').toBeGreaterThan(0);
  e2e.noted748 = noted;
});

Then('the stage actions menu of stage {int} is open', async ({ e2e }, n) => {
  const page = e2e.window;
  await expect(stageMenu(page)).toBeVisible({ timeout: AT_ONCE });
  await expect(stageMenuButton(page, n)).toHaveAttribute('aria-expanded', 'true', { timeout: AT_ONCE });
  await expect(stageMenu(page).getByRole('menuitem').first()).toBeVisible();
});

Then('stage {int} was not drawn again', async ({ e2e }, n) => {
  const s = stage(e2e.window, n);
  expect(await s.evaluate((el) => el.e2eNoted748 === true), `stage ${n} is the same element, not drawn again`).toBe(true);
  const cards = await s.getByTestId('roadmap-item').evaluateAll((els) => els.map((el) => el.e2eNoted748 === true));
  expect(cards.length, `stage ${n} still shows its cards`).toBeGreaterThan(0);
  expect(cards.every(Boolean), `the cards of stage ${n} are the same elements, not drawn again`).toBe(true);
});

// after two frames (the layout settled), the same scrolling list at the same scrollTop, the stage at the same top
Then('the roadmap has not scrolled and stage {int} has not moved on the screen', async ({ e2e }, n) => {
  const before = e2e.noted748;
  expect(before, 'the scroll position noted earlier').toBeTruthy();
  const now = await stage(e2e.window, n).evaluate((el) => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => {
    const scroller = window.e2eScroller748;
    done({ same: !!scroller && scroller.isConnected, scrollTop: scroller ? scroller.scrollTop : null, top: el.getBoundingClientRect().top });
  }))));
  expect(now.same, 'the scrolling list is still the same element').toBe(true);
  expect(Math.abs(now.scrollTop - before.scrollTop), `the list stays scrolled at ${before.scrollTop}px, not ${now.scrollTop}px`).toBeLessThanOrEqual(1);
  expect(Math.abs(now.top - before.top), `stage ${n} stays at ${before.top}px from the top, not ${now.top}px`).toBeLessThanOrEqual(1);
});

// ---- the menu's entries --------------------------------------------------------------------------------

// the menu's entries in order, cut into groups at each separator: [["Disable", "Run this stage"], …]
const groupsOf = (menu) => menu.evaluate((el) => {
  const label = (item) => {
    const copy = item.cloneNode(true);
    for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
    return copy.textContent.replace(/\s+/g, ' ').trim();
  };
  const groups = [[]];
  for (const node of el.querySelectorAll('[role="menuitem"], [role="separator"]')) {
    if (node.getAttribute('role') === 'separator') groups.push([]);
    else groups[groups.length - 1].push(label(node));
  }
  return groups.filter((g) => g.length);
});

// one row per group, its entries separated by commas
Then('the stage actions menu shows these groups of entries, divided by lines:', async ({ e2e }, table) => {
  const expected = table.raw().map(([row]) => row.split(',').map((s) => s.trim()).filter(Boolean));
  const menu = stageMenu(e2e.window);
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('separator')).toHaveCount(expected.length - 1);
  expect(await groupsOf(menu)).toEqual(expected);
});

// every text of the menu is inside an entry: no reason or hint line under one
Then('the stage actions menu shows no explanation line', async ({ e2e }) => {
  const menu = stageMenu(e2e.window);
  await expect(menu).toBeVisible();
  const loose = await menu.evaluate((el) => {
    const out = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent.trim();
      if (text && !node.parentElement.closest('[role="menuitem"]')) out.push(text);
    }
    return out;
  });
  expect(loose, 'text in the menu outside its entries').toEqual([]);
});

Then('the stage actions menu does not offer {string}', async ({ e2e }, name) => {
  const menu = stageMenu(e2e.window);
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem', { name, exact: true })).toHaveCount(0);
  await expect(menu.getByText(name, { exact: true })).toHaveCount(0);
});

Then('the stage actions menu ends with {string}, shown as a dangerous action', async ({ e2e }, name) => {
  const menu = stageMenu(e2e.window);
  const last = menu.getByRole('menuitem').last();
  await expect(last).toHaveAccessibleName(name);
  await expect(last).toHaveAttribute('data-testid', 'roadmap-stage-remove');
  const danger = await last.evaluate((el) => el.getAttribute('data-tone') === 'danger' || /\bdanger\b/.test(el.className));
  expect(danger, `"${name}" is a danger entry (data-tone="danger" or a danger class)`).toBe(true);
});

// ---- Remove from roadmap ----------------------------------------------------------------------------------

Then('the confirm dialog asks {string}', async ({ e2e }, question) => {
  const dialog = confirmModal(e2e.window);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(question);
});

// dimmed and refused (aria-disabled), its reason in its tooltip only, no line about it in the menu
Then('the stage actions menu entry {string} is refused, with its reason in its tooltip only', async ({ e2e }, name) => {
  const page = e2e.window;
  const menu = stageMenu(page);
  const entry = menu.getByRole('menuitem', { name, exact: true });
  await expect(entry).toBeVisible();
  await expect(entry).toHaveAttribute('aria-disabled', 'true');
  await entry.hover();
  const title = (await entry.getAttribute('title')) || '';
  const card = page.getByRole('tooltip').filter({ visible: true });
  const tip = title.trim() || ((await card.count()) ? (await card.first().innerText()).trim() : '');
  expect(tip, `the tooltip of the refused "${name}" says why`).not.toBe('');
  expect(tip).not.toBe(name);
  const shown = (await menu.innerText()).replace(/\s+/g, ' ');
  expect(shown.includes(tip.replace(/\s+/g, ' ')), `the reason "${tip}" shows only in the tooltip, not in the menu`).toBe(false);
});

// a refused entry still takes the click (aria-disabled, not disabled): the click must do nothing
When('I try {string} in the stage actions menu', async ({ e2e }, name) => {
  await stageMenu(e2e.window).getByRole('menuitem', { name, exact: true }).click({ force: true });
});

Then('no confirm dialog opens', async ({ e2e }) => {
  await expect(confirmModal(e2e.window)).toBeHidden();
});

// ---- #131: the menu whole inside the window; the "Disabled" badge as a button ----------------------------
// What the screen exposes (new for #131):
// - the stage's menu is placed in the window (position: fixed): below its ⋮ button, else above it, never under
//   the app's header (<header class="topbar">, role banner) nor past the window's bottom; when neither side holds
//   it, it scrolls inside the window, its first entry visible.
// - a disabled stage's badge data-testid="roadmap-stage-disabled" (exists, #284) is a <button> (data-rm-toggle-stage),
//   its text "Disabled", its accessible name "Enable stage N" (pt-BR "Ativar a etapa N"); in the Tab order; Enter,
//   Space or a click enable the stage as the menu's "Enable" does (the "Enabled stage N" toast with Undo).

const disabledBadge = (page, n) => stage(page, n).getByTestId('roadmap-stage-disabled');
const windowHeight = (page) => page.evaluate(() => window.innerHeight);
const headerBottom = async (page) => {
  const box = await page.getByRole('banner').first().boundingBox();
  expect(box, "the app's header").toBeTruthy();
  return box.y + box.height;
};

// scrolls the roadmap's scrolling list so stage n's ⋮ button ends a few pixels above the window's bottom
When('I scroll the roadmap so the ⋮ button of stage {int} sits at the bottom of the window', async ({ e2e }, n) => {
  const page = e2e.window;
  const button = stageMenuButton(page, n);
  await expect(button).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(async () => {
    await button.evaluate((el) => {
      const scrolls = (x) => x.scrollHeight > x.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(x).overflowY);
      let box = el.parentElement;
      while (box && !scrolls(box)) box = box.parentElement;
      const scroller = box || document.scrollingElement;
      scroller.scrollTop += el.getBoundingClientRect().bottom - (window.innerHeight - 12);
    });
    const box = await button.boundingBox();
    const height = await windowHeight(page);
    expect(box, `the ⋮ button of stage ${n}`).toBeTruthy();
    expect(box.y + box.height, `the ⋮ button of stage ${n} ends inside the window (${height}px)`).toBeLessThanOrEqual(height);
    expect(box.y + box.height, `the ⋮ button of stage ${n} sits in the window's last 80px (${height}px)`).toBeGreaterThan(height - 80);
  }).toPass({ timeout: LOAD_TIMEOUT });
});

// the menu's box: under the header's bottom, above the window's bottom (1px for rounding)
Then("the stage actions menu lies whole inside the window, below the app's header", async ({ e2e }) => {
  const page = e2e.window;
  const menu = stageMenu(page);
  await expect(menu).toBeVisible();
  const [box, top, height] = [await menu.boundingBox(), await headerBottom(page), await windowHeight(page)];
  expect(box, 'the stage actions menu').toBeTruthy();
  expect(box.y, `the menu's top (${box.y}px) is below the app's header (${top}px)`).toBeGreaterThanOrEqual(top - 1);
  expect(box.y + box.height, `the menu's bottom (${box.y + box.height}px) is inside the window (${height}px)`).toBeLessThanOrEqual(height + 1);
});

// its first entry: inside the menu's visible box and the window, and nothing over its middle (the header, the clip)
Then("the stage actions menu's first entry is fully visible", async ({ e2e }) => {
  const page = e2e.window;
  const first = stageMenu(page).getByRole('menuitem').first();
  await expect(first).toBeVisible();
  await expect(first).toBeInViewport({ ratio: 1 });
  const seen = await first.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const m = el.closest('[role="menu"]').getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { inMenu: r.top >= m.top - 1 && r.bottom <= m.bottom + 1, onTop: !!hit && (hit === el || el.contains(hit)) };
  });
  expect(seen.inMenu, 'the first entry is not cut by the menu\'s own scroll').toBe(true);
  expect(seen.onTop, 'nothing covers the first entry').toBe(true);
  const [box, top] = [await first.boundingBox(), await headerBottom(page)];
  expect(box.y, `the first entry (${box.y}px) is below the app's header (${top}px)`).toBeGreaterThanOrEqual(top - 1);
});

Then('the {string} badge of stage {int} is a button named {string}', async ({ e2e }, text, n, name) => {
  const badge = disabledBadge(e2e.window, n);
  await expect(badge).toHaveText(text, { timeout: LOAD_TIMEOUT });
  await expect(badge).toHaveRole('button');
  await expect(badge).toHaveAccessibleName(name);
  await expect(badge).toBeEnabled();
  await expect(stage(e2e.window, n).getByRole('button', { name, exact: true })).toHaveAttribute('data-testid', 'roadmap-stage-disabled');
});

When('I click the {string} badge of stage {int}', async ({ e2e }, text, n) => {
  const badge = disabledBadge(e2e.window, n);
  await expect(badge).toHaveText(text, { timeout: LOAD_TIMEOUT });
  await badge.click();
});

// from the stage's ⋮ button, Shift+Tab back along the stage's head until the badge has the focus (a <span> never would)
When('I reach the {string} badge of stage {int} with the Tab key', async ({ e2e }, text, n) => {
  const page = e2e.window;
  const badge = disabledBadge(page, n);
  await expect(badge).toHaveText(text, { timeout: LOAD_TIMEOUT });
  await stageMenuButton(page, n).focus();
  for (let k = 0; k < 15 && !(await badge.evaluate((el) => el === document.activeElement)); k += 1) await page.keyboard.press('Shift+Tab');
  await expect(badge, `the "${text}" badge of stage ${n} takes the focus with the Tab key`).toBeFocused();
});

When('I press {word} on the {string} badge of stage {int}', async ({ e2e }, key, text, n) => {
  expect(['Enter', 'Space'], `a key the badge answers, not "${key}"`).toContain(key);
  const badge = disabledBadge(e2e.window, n);
  await expect(badge).toHaveText(text);
  await expect(badge).toBeFocused();
  await e2e.window.keyboard.press(key);
});

// ---- #136: "Open run" first in a stage's menu ------------------------------------------------------------
// What the screen exposes (new for #136):
// - when the stage's items have a run, the menu's first group holds one entry per run, data-testid=
//   "roadmap-stage-open-run": "Open run" for a single run ("Abrir execução" in pt-BR), "Open run · #<n>
//   <short title>" for several (the one waiting for the owner, or running, first); a separator follows it,
//   then Disable/Enable. Choosing one opens that run's Run screen (as the row's run chip does) and closes the menu.
// - a stage whose items have no run shows no such entry: the menu starts with Disable/Enable.

// the first group (up to the first separator) holds only this entry, the run's entry
Then('the stage actions menu starts with {string}, divided by a line from the other entries', async ({ e2e }, name) => {
  const menu = stageMenu(e2e.window);
  await expect(menu).toBeVisible();
  const first = menu.getByRole('menuitem').first();
  await expect(first).toHaveAccessibleName(name);
  await expect(first).toHaveAttribute('data-testid', 'roadmap-stage-open-run');
  await expect(menu.getByTestId('roadmap-stage-open-run')).toHaveCount(1);
  const groups = await groupsOf(menu);
  expect(groups.length, 'the menu has entries after the line').toBeGreaterThan(1);
  expect(groups[0], `the menu's first group is "${name}" alone`).toEqual([name]);
});

Then("the stage actions menu's first entry is {string}", async ({ e2e }, name) => {
  const menu = stageMenu(e2e.window);
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem').first()).toHaveAccessibleName(name);
});

Then('the stage actions menu offers no entry to open a run', async ({ e2e }) => {
  const menu = stageMenu(e2e.window);
  await expect(menu).toBeVisible();
  await expect(menu.getByTestId('roadmap-stage-open-run')).toHaveCount(0);
  await expect(menu.getByRole('menuitem', { name: /^Open run/ })).toHaveCount(0);
});

Then('the stage actions menu of stage {int} is closed', async ({ e2e }, n) => {
  const page = e2e.window;
  await expect(page.getByRole('menu').filter({ visible: true })).toHaveCount(0);
  if (await stageMenuButton(page, n).count()) await expect(stageMenuButton(page, n)).not.toHaveAttribute('aria-expanded', 'true');
});

// ---- #210: a release block's ⋮ menu: Remove from the roadmap, Stop, Open run ---------------------------
// What the screen exposes (new for #210):
// - every release block (data-testid="roadmap-release-block", data-release = its version, #291) has a ⋮
//   button data-testid="roadmap-release-menu", accessible name "Release actions", aria-haspopup="menu",
//   opening the ui-kit's shared menu (role="menu", entries role="menuitem"), as the stage's (#748).
// - its entries, where they apply: "Open run" (data-testid="roadmap-release-open-run"), "Check the release
//   again", "Stop" (data-testid="roadmap-release-stop", a running release only) and "Remove from the
//   roadmap" (data-testid="roadmap-release-remove", never on a running release). Remove asks first in the
//   confirm modal (data-testid="confirm-modal") "Remove Release <version> from the roadmap? Its run stays
//   in the history", its button "Remove"; then the block and its cut line go, and a toast offers Undo.
// The release run is seeded into the demo workspace as scripts/screenshot/views/releases.js demoReleaseRun
// does: a release.yaml run (failed: its summary.json; running: no summary, owner.json kept alive by another
// app, studio-pc) and the cut line's release entry ({ kind: 'release' }, or an older stage's `release`)
// renamed and given the run (`status`, `runId`). The app reloads to read the release runs.

const MINUTE = 60000;
const RELEASE_GROUPS = [{ name: 'Regression', steps: ['unit', 'e2e', 'suite_blocked'] }, { name: 'Fix', steps: ['fix', 'regression_failed'] }, { name: 'Ship', steps: ['ship', 'ship_failed'] }];
const releaseBlock210 = (page, version) => page.locator(`[data-testid="roadmap-release-block"][data-release="${version}"]`).filter({ visible: true }).first();
const releaseMenuButton = (page, version) => releaseBlock210(page, version).getByTestId('roadmap-release-menu');
const releaseMenu = (page) => page.getByRole('menu').filter({ visible: true }).first();

// the run lives in another app (studio-pc): its heartbeat stays fresh until the scratch folder goes
function keepReleaseOwnerAlive(dir, startedAt) {
  const data = { pid: 4242, host: 'studio-pc', role: 'run', started_at: startedAt };
  let timer = null;
  const beat = () => {
    try { fs.writeFileSync(path.join(dir, 'owner.json'), JSON.stringify({ ...data, heartbeat_at: new Date().toISOString() })); } catch { clearInterval(timer); }
  };
  beat();
  timer = setInterval(beat, 5000);
  timer.unref?.();
}

// state: 'failed' (unit, then E2E red: the run ended failed) or 'running' (in its E2E suite)
async function seedReleaseRun(e2e, cut, version, state) {
  const start = Date.now() - 30 * MINUTE;
  const iso = (m) => new Date(start + m * MINUTE).toISOString();
  const stamp = iso(0).replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const runId = `${stamp}-rel00210`;
  const projectId = e2e.project.id;
  const dir = path.join(e2e.scratch, 'workspace', 'runs', runId);
  fs.mkdirSync(dir, { recursive: true });
  const inputs = { task: `Check the release ${version} of demo`, version };
  const events = [
    { ts: iso(0), type: 'workflow.started', workflow: 'release', file: 'release.yaml', project_id: projectId, mock: false, groups: RELEASE_GROUPS, inputs },
    { ts: iso(0), type: 'step.started', step_id: 'unit', step_type: 'suite' },
    { ts: iso(8), type: 'step.finished', step_id: 'unit', duration_ms: 8 * MINUTE },
    { ts: iso(8), type: 'step.started', step_id: 'e2e', step_type: 'suite' },
  ];
  if (state === 'failed') {
    events.push({ ts: iso(20), type: 'step.failed', step_id: 'e2e', duration_ms: 12 * MINUTE, error: 'E2E suite red: 3 failed' });
    events.push({ ts: iso(20), type: 'workflow.finished', status: 'failed', summary: { cost_usd: 0, duration_ms: 20 * MINUTE } });
  }
  fs.writeFileSync(path.join(dir, 'events.jsonl'), `${events.map((e, i) => JSON.stringify({ seq: i + 1, run_id: runId, ...e })).join('\n')}\n`);
  if (state === 'failed') {
    fs.writeFileSync(path.join(dir, 'summary.json'), JSON.stringify({
      run_id: runId, workflow: 'release', project_id: projectId, mock: false, groups: RELEASE_GROUPS, status: 'failed',
      started_at: iso(0), finished_at: iso(20), duration_ms: 20 * MINUTE, inputs, sessions: [],
    }, null, 2));
  } else {
    keepReleaseOwnerAlive(dir, iso(0));
  }
  // #253: no cut line: the roadmap is left as the demo has it, the Roadmap places the release by its runs
  if (cut) editRoadmap(e2e, (r) => {
    const entry = r.stages.find((s) => s.kind === 'release' && s.name === cut);
    const line = r.stages.find((s) => s.release?.name === cut);
    expect(entry || line, `the demo roadmap's cut line "${cut}"`).toBeTruthy();
    if (entry) Object.assign(entry, { name: version, status: state, runId });
    else line.release = { ...line.release, name: version, status: state, runId };
  });
  await e2e.window.reload();
  await e2e.window.waitForLoadState('domcontentloaded');
}

Given('the roadmap\'s cut line {string} became the release {string}, whose release run failed', async ({ e2e }, cut, version) => {
  await seedReleaseRun(e2e, cut, version, 'failed');
});

Given('the roadmap\'s cut line {string} became the release {string}, whose release run is still running', async ({ e2e }, cut, version) => {
  await seedReleaseRun(e2e, cut, version, 'running');
});

// #253: a release run that did not ship, started without any release entry (no cut line names it): the
// Roadmap still draws its block (the next release's runs, after the last stage holding one of them)
Given('the release run of {string} failed, with no release entry in the roadmap', async ({ e2e }, version) => {
  await seedReleaseRun(e2e, null, version, 'failed');
});

When('I open the ⋮ menu of the release block {string}', async ({ e2e }, version) => {
  const page = e2e.window;
  const button = releaseMenuButton(page, version);
  await expect(button, `the ⋮ button of the release block "${version}"`).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(button).toHaveAccessibleName('Release actions');
  await expect(button).toHaveAttribute('aria-haspopup', 'menu');
  await scrollTo(button);
  await button.click();
  await expect(releaseMenu(page)).toBeVisible({ timeout: AT_ONCE });
  await expect(button).toHaveAttribute('aria-expanded', 'true');
});

Then('the release actions menu offers {string}', async ({ e2e }, name) => {
  const entry = releaseMenu(e2e.window).getByRole('menuitem', { name, exact: true });
  await expect(entry).toBeVisible();
  await expect(entry).not.toHaveAttribute('aria-disabled', 'true');
});

Then('the release actions menu does not offer {string}', async ({ e2e }, name) => {
  const menu = releaseMenu(e2e.window);
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem', { name, exact: true })).toHaveCount(0);
  await expect(menu.getByText(name, { exact: true })).toHaveCount(0);
});

When('I choose {string} in the release actions menu', async ({ e2e }, name) => {
  await releaseMenu(e2e.window).getByRole('menuitem', { name, exact: true }).click();
});
