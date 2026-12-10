// Steps of fronts/build/features/213-roadmap-station-pill.feature: a roadmap station's pill (the station the run
// is at, fronts/build/views/backlog/backlog-roadmap.js stationHtml) is drawn above the track line between the
// stations (backlog.css .rm-station::before) and stays inside its column, its label cut with an ellipsis and its
// whole text in its tooltip when it does not fit (#213). Locators are roles and data-testid only.
// Reused: "the app is open in {string} at its minimum window size" (features/steps/narrow-panels.steps.js),
// "I open {string} in the sidebar" (app.steps.js), "I open the Roadmap" (backlog.steps.js).
//
// What the screen exposes: a row data-testid="roadmap-item", its lane data-testid="roadmap-pipeline", its stations
// data-testid="roadmap-station" (data-step = the group's English name, data-state); the pill is the station's button,
// its label data-testid="status-label"; the station's hover card is its first role="tooltip" (shown on hover of
// the pill), or the pill carries a title.

const fs = require('fs');
const path = require('path');
const { expect } = require('@playwright/test');
const { Given, Then } = require('../../../../features/steps/fixtures');
const workflows = require('../../../../features/support/workflows');
const { scrollTo } = require('../../../../features/support/scroll-to');

const LOAD_TIMEOUT = 30000;
const MINUTE = 60000;
// the station → the human gate of feature.yaml that waits there
const GATES = { Develop: 'developer_check' };

function editRoadmap(e2e, fn) {
  const file = path.join(e2e.scratch, 'workspace', 'backlog', `${e2e.project.id}.roadmap.json`);
  const r = JSON.parse(fs.readFileSync(file, 'utf8'));
  fn(r);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ ...r, updatedAt: new Date().toISOString() }, null, 2));
  fs.renameSync(tmp, file);
}

// the run lives in another app (studio-pc): its heartbeat stays fresh until the scratch folder goes
function keepOwnerAlive(runDir) {
  const data = { pid: 4243, host: 'studio-pc', role: 'run', started_at: new Date(Date.now() - 30 * MINUTE).toISOString() };
  let timer = null;
  const beat = () => {
    try { fs.writeFileSync(path.join(runDir, 'owner.json'), JSON.stringify({ ...data, heartbeat_at: new Date().toISOString() })); } catch { clearInterval(timer); }
  };
  beat();
  timer = setInterval(beat, 5000);
  timer.unref?.();
}

// A live Feature run (Validated, Local, not simulated) that developed and waits at the station's gate; the demo's
// stages are replaced by one stage holding its item (the run is written first, so the roadmap never names a run
// that is not there)
Given('the roadmap has an item {string} waiting for me at the {string} station', async ({ e2e }, title, station) => {
  const gate = GATES[station];
  expect(gate, `a gate of feature.yaml at the "${station}" station`).toBeTruthy();
  const number = 2130;
  const issue = { number, url: `${e2e.project.repo}/issues/${number}`, title, body: `A small change for the scenarios of #213: ${title}.`, knownPullRequests: [] };
  const inputs = { ...workflows.LOCAL, ...workflows.VALIDATED };
  const now = Date.now();
  const at = (m) => new Date(now - m * MINUTE).toISOString();
  const runId = `${at(30).replace(/[-:]/g, '').replace('T', '-').slice(0, 15)}-pill213`;
  const runDir = path.join(e2e.scratch, 'workspace', 'runs', runId);
  const { name: workflow, file } = workflows.FEATURE;
  const events = [
    { ts: at(30), type: 'workflow.started', workflow, file, project_id: e2e.project.id, inputs, issues: [{ number, url: issue.url, title }], mock: false, run_dir: runDir },
    { ts: at(29), type: 'step.started', step_id: 'develop', step_type: 'agent', agent: 'developer' },
    { ts: at(29), type: 'session.opened', session_id: 's-develop', session: { agent: 'developer', provider: 'claude', model: 'claude-sonnet-5-5' } },
    { ts: at(10), type: 'step.finished', step_id: 'develop', duration_ms: 19 * MINUTE, output: { branch: 'feature/pill213' } },
    { ts: at(9), type: 'step.started', step_id: gate, step_type: 'human_approval' },
    { ts: at(9), type: 'approval.requested', step_id: gate, approval_id: `gate-${gate}-213`, message: 'Try the change in its worktree, then approve or send it back.' },
  ];
  fs.mkdirSync(runDir, { recursive: true });
  fs.writeFileSync(path.join(runDir, 'events.jsonl'), `${events.map((e, i) => JSON.stringify({ seq: i + 1, run_id: runId, ...e })).join('\n')}\n`);
  keepOwnerAlive(runDir);
  editRoadmap(e2e, (r) => {
    const model = r.stages.flatMap((s) => s.items).find((x) => x.status === 'planned' && !x.runId && !x.error);
    expect(model, 'a planned item in the demo roadmap').toBeTruthy();
    const base = JSON.parse(JSON.stringify(model));
    for (const k of ['issues', 'reason', 'modeReason', 'origin', 'cost', 'files', 'release', 'then', 'findings']) delete base[k];
    const item = { ...base, id: 'pill-213-item', ...issue, issues: [issue], workflow: file, workflowName: workflow, inputs, mock: false, status: 'running', waiting: true, runId, runs: [runId], error: null };
    Object.assign(r, { state: 'running', simulated: false, pausedBy: null, error: null, scope: null, budget: null, live: false, stages: [{ id: 'stage-pill-213', name: 'Pill 213', note: '', items: [item] }] });
  });
});

// ---- the station's pill ------------------------------------------------------------------------------

const stationOf = (page, title, name) => page.getByTestId('roadmap-item').filter({ hasText: title }).first()
  .getByTestId('roadmap-pipeline').locator(`[data-testid="roadmap-station"][data-step="${GATES[name] || name}"]`); // the pill of a run waiting after a station sits on the gate's station (data-step = the gate id)

async function pillOf(page, title, name) {
  const station = stationOf(page, title, name);
  await expect(station, `the "${name}" station of "${title}"`).toHaveCount(1, { timeout: LOAD_TIMEOUT });
  const pill = station.getByRole('button').first();
  await expect(pill, `the pill of the "${name}" station`).toBeVisible({ timeout: LOAD_TIMEOUT });
  await scrollTo(pill);
  return { station, pill, label: pill.getByTestId('status-label') };
}

Then('the {string} station of the roadmap item {string} shows the pill {string}', async ({ e2e }, name, title, text) => {
  const { label } = await pillOf(e2e.window, title, name);
  await expect(label).toHaveText(text);
});

// Measures the pill in the page with `fn` (which answers null for a detached pill). A live event may draw its card
// again in between, and a detached element measures 0 × 0: the pill is looked up and measured again. Only a missing
// measure is tried again; what it says is checked once, by the step.
async function measured(page, title, name, fn) {
  let out = null;
  await expect(async () => {
    out = await (await pillOf(page, title, name)).pill.evaluate(fn);
    expect(out, 'the pill is in the page while it is measured').not.toBeNull();
  }).toPass({ timeout: LOAD_TIMEOUT });
  return out;
}

// every point of the label's visible part (its box clipped by the pill and the station) hits the pill: the track of
// the next station (a pseudo-element, hit as its station) is never on top of it
Then('no track line is drawn over the pill of the {string} station of the roadmap item {string}', async ({ e2e }, name, title) => {
  const page = e2e.window;
  await page.mouse.move(0, 0); // no hover card over the lane
  const misses = await measured(page, title, name, (btn) => {
    if (!btn.isConnected) return null;
    const label = btn.querySelector('[data-testid="status-label"]');
    const station = btn.closest('[data-testid="roadmap-station"]');
    const a = label.getBoundingClientRect();
    const b = btn.getBoundingClientRect();
    const s = station.getBoundingClientRect();
    const left = Math.max(a.left, b.left, s.left) + 1;
    const right = Math.min(a.right, b.right, s.right) - 1;
    const out = [];
    // the track runs through the middle of the station: sample the label's line there and just around it
    for (const y of [s.top + s.height / 2 - 1, s.top + s.height / 2, s.top + s.height / 2 + 1]) {
      for (let i = 0; i <= 12; i++) {
        const x = left + ((right - left) * i) / 12;
        const hit = document.elementFromPoint(x, y);
        if (!hit || !btn.contains(hit)) out.push(`${Math.round(x)},${Math.round(y)} → ${hit ? `${hit.tagName.toLowerCase()}.${String(hit.className).replace(/\s+/g, '.')}` : 'nothing'}`);
      }
    }
    return out;
  });
  expect(misses, 'points of the pill\'s label covered by something else (the track of the next station?)').toEqual([]);
});

Then('the pill of the {string} station of the roadmap item {string} stays inside its station, on one line', async ({ e2e }, name, title) => {
  const box = await measured(e2e.window, title, name, (btn) => {
    if (!btn.isConnected) return null;
    const label = btn.querySelector('[data-testid="status-label"]');
    const s = btn.closest('[data-testid="roadmap-station"]').getBoundingClientRect();
    const b = btn.getBoundingClientRect();
    const lineHeight = parseFloat(getComputedStyle(label).lineHeight) || parseFloat(getComputedStyle(label).fontSize) * 1.4;
    return { left: b.left - s.left, right: s.right - b.right, labelHeight: label.getBoundingClientRect().height, lineHeight };
  });
  expect(box.left, 'the pill starts inside its station').toBeGreaterThanOrEqual(-0.5);
  expect(box.right, 'the pill ends inside its station').toBeGreaterThanOrEqual(-0.5);
  expect(box.labelHeight, 'the label is on one line').toBeLessThan(box.lineHeight * 1.5);
});

Then('the pill of the {string} station of the roadmap item {string} is cut with an ellipsis when it does not fit, and its tooltip reads {string}', async ({ e2e }, name, title, text) => {
  const page = e2e.window;
  const { station, pill } = await pillOf(page, title, name);
  const cut = await measured(page, title, name, (btn) => {
    if (!btn.isConnected) return null;
    // the element that clips the text: the label, or the pill itself
    const label = btn.querySelector('[data-testid="status-label"]');
    const clipper = [label, btn].find((el) => el.scrollWidth > el.clientWidth + 1);
    return clipper ? { overflowing: true, ellipsis: getComputedStyle(clipper).textOverflow } : { overflowing: false, ellipsis: '' };
  });
  if (cut.overflowing) expect(cut.ellipsis, 'a label that does not fit is cut with an ellipsis').toBe('ellipsis');
  // a live event may redraw the card under the mouse, and its tooltip goes with it: leave, and hover again
  await expect(async () => {
    await page.mouse.move(0, 0);
    await pill.hover({ timeout: 2000 });
    const card = station.getByRole('tooltip').first();
    await card.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {}); // or the pill's own title
    const title_ = (await pill.getAttribute('title')) || '';
    const cardText = (await card.isVisible()) ? await card.innerText() : '';
    expect(`${cardText} ${title_}`.toLocaleLowerCase(), `the pill's tooltip ("${cardText}"${title_ ? `, title "${title_}"` : ''}) gives its whole text`).toContain(text.toLocaleLowerCase());
  }).toPass({ timeout: LOAD_TIMEOUT });
});
