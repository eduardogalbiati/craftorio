// #587: after a restart a running roadmap fills its free slots by itself. A run that ends right before
// the app closes never reaches the roadmap: its dispatch (runs.js dispatchSoon, one second after the end)
// is cancelled by the shutdown. The next service started on the workspace (setWorkspace: the start-up of
// the app and of `npm run serve`) must start the planned item in the slot that run left, with nobody
// touching the roadmap.
//
// Seams: two services on one workspace folder, as recover-live-runs-607.test.js; the "crash" is the
// first service's shutdown right after its run ended. Concurrent runs off (one slot, simulations count).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const roadmaps = require('../../domains/roadmap/roadmap');
const { setupWorkspace } = require('../../domains/workspace/workspace');
const { createService } = require('../../service');
const { ISSUE_WORKFLOW, RESUME_WORKFLOW, roadmapIssue, roadmapProject } = require('./helpers');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, what, ms = 20000) {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(50);
  }
}

const untilIdle = (service) => waitFor(() => service.api['runs:active']().length === 0, 'the service to be idle', 60000);

function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roadmap-restart-ws-'));
  const cliHome = fs.mkdtempSync(path.join(os.tmpdir(), 'roadmap-restart-cli-home-'));
  process.env.CRAFTORIO_SIMULATION_ONLY = '1';
  process.env.CRAFTORIO_MOCK_DELAY_SCALE ??= '0.05';
  const services = [];
  t.after(async () => {
    for (const s of services) {
      if (s.down) continue;
      for (const run of s.api['runs:active']()) {
        try { s.api['run:stop']({ runId: run.runId }); } catch { /* already ended */ }
      }
      await untilIdle(s.service).catch(() => {});
      s.service.shutdown();
    }
    for (let i = 0; ; i++) {
      try { fs.rmSync(dir, { recursive: true, force: true }); break; } catch (e) {
        if (i >= 100 || !['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(e.code)) throw e;
        await sleep(100);
      }
    }
    fs.rmSync(cliHome, { recursive: true, force: true });
  });
  return { dir, cliHome, services };
}

// a service on the scratch workspace; its gates are approved
function boot(sc) {
  const service = createService({ host: { trashItem: async () => {}, appVersion: '9.9.9', isPackaged: false, cliHome: sc.cliHome } });
  service.events.on('run:event', (ev) => {
    if (ev.type === 'approval.requested') setImmediate(() => service.api['approval:resolve']({ runId: ev.run_id, id: ev.approval_id, answer: true }));
  });
  const s = { service, api: service.api, down: false };
  sc.services.push(s);
  service.setWorkspace(setupWorkspace(sc.dir, { persist: false }));
  return s;
}

function shutdown(s) { s.service.shutdown(); s.down = true; }

test('#587 a run that ends right before the app closes: after the restart the roadmap starts the next item in its slot by itself', async (t) => {
  const sc = scratch(t);
  const a = boot(sc);
  const ws = a.service.workspace();
  fs.writeFileSync(path.join(ws.workflows, 'fixture-issue.yaml'), ISSUE_WORKFLOW);
  fs.writeFileSync(path.join(ws.workflows, 'fixture-resume.yaml'), RESUME_WORKFLOW);
  a.api['settings:set']({ concurrentRuns: { enabled: false, max: 1, perProject: null, countSimulations: true } });
  const p = await roadmapProject(a.api, ws, t, [1, 2], 'restart-587');

  // the run of item #1, ended (merged: a simulation that succeeded) right before the app closed
  const { runId } = await a.api['run:start']({ file: 'fixture-resume.yaml', inputs: {}, mock: true });
  await waitFor(() => a.api['runs:active']().length === 0 && fs.existsSync(path.join(ws.runs, runId, 'summary.json')), 'the first run to end');
  roadmaps.saveStages(ws.backlog, p.id, [
    { items: [
      { workflow: 'fixture-issue.yaml', number: 1, mock: true },
      { workflow: 'fixture-issue.yaml', number: 2, mock: true },
    ] },
  ], { issues: [roadmapIssue(1), roadmapIssue(2)] });
  const [first, next] = roadmaps.readRoadmap(ws.backlog, p.id).stages[0].items;
  roadmaps.setState(ws.backlog, p.id, 'running', { simulated: true, stage: null });
  roadmaps.markStarted(ws.backlog, p.id, first.id, { runId });
  // the app closes before its dispatch: nothing advanced the roadmap since the run ended
  shutdown(a);
  assert.equal(roadmaps.findItem(roadmaps.readRoadmap(ws.backlog, p.id), next.id).runId || null, null, 'the next item is still planned when the app closes');

  const b = boot(sc);
  const item = () => roadmaps.findItem(roadmaps.readRoadmap(b.service.workspace().backlog, p.id), next.id);
  await waitFor(() => !!item()?.runId, 'the next item to start in the free slot after the restart', 5000)
    .catch(() => assert.fail(`after the restart the roadmap stood still: item #2 is ${JSON.stringify({ status: item()?.status, runId: item()?.runId || null, error: item()?.error || null })}, the roadmap is ${roadmaps.readRoadmap(b.service.workspace().backlog, p.id).state}`));
  assert.equal(roadmaps.readRoadmap(b.service.workspace().backlog, p.id).state, 'running');
});

// The evidence of #587 (2026-12-10): item #566 failed at 18:03 and paused the roadmap; #571 ended at 18:06
// (paused: nothing started); the app restarted at 18:07; at 18:11 the owner resumed #566's run from a
// step (runs:resume → roadmaps.adoptResumed: the roadmap is `running` again). Two runs of three, #573
// `planned` with no reason to wait, for 35 minutes, until a save with nothing changed started it.
// Here: two slots (simulations count), item #1's run paused the roadmap, item #2 planned; after the
// restart #1's run is resumed from its agent step (a slow turn: it keeps its slot). The free slot is #2's.
test('#587 after a restart, a resumed run that sets the paused roadmap running again: the planned item starts in the free slot, with no edit', async (t) => {
  const sc = scratch(t);
  const a = boot(sc);
  const ws = a.service.workspace();
  fs.writeFileSync(path.join(ws.workflows, 'fixture-issue.yaml'), ISSUE_WORKFLOW);
  a.api['settings:set']({
    concurrentRuns: { enabled: true, max: 2, perProject: null, countSimulations: true },
    machineProfile: { mode: 'manual', concurrentRuns: 2 },
  });
  const p = await roadmapProject(a.api, ws, t, [1, 2], 'resume-587');
  const project = (await a.api['projects:list']()).find((x) => x.id === p.id);

  // item #1's run, failed (stopped in its first turn): the roadmap stops at it and #2 never starts
  const { runId } = await a.api['run:start']({ file: 'fixture-issue.yaml', inputs: { task: 'Issue 1', repo_path: project.folder }, mock: true });
  a.api['run:stop']({ runId });
  await waitFor(() => a.api['runs:active']().length === 0 && fs.existsSync(path.join(ws.runs, runId, 'summary.json')), 'item #1\'s run to end');
  roadmaps.saveStages(ws.backlog, p.id, [
    { items: [
      { workflow: 'fixture-issue.yaml', number: 1, mock: true },
      { workflow: 'fixture-issue.yaml', number: 2, mock: true },
    ] },
  ], { issues: [roadmapIssue(1), roadmapIssue(2)] });
  const [first, next] = roadmaps.readRoadmap(ws.backlog, p.id).stages[0].items;
  roadmaps.setState(ws.backlog, p.id, 'running', { simulated: true, stage: null });
  roadmaps.markStarted(ws.backlog, p.id, first.id, { runId });
  shutdown(a);

  const b = boot(sc);
  const backlogDir = b.service.workspace().backlog;
  // the start-up dispatch settles #1's failure: the roadmap pauses at it, and stays paused
  await waitFor(() => roadmaps.readRoadmap(backlogDir, p.id).state === 'paused', 'the failure to pause the roadmap', 5000);
  await sleep(1000);
  assert.equal(roadmaps.readRoadmap(backlogDir, p.id).pausedBy, first.id, 'paused by #1\'s failure');
  assert.equal(roadmaps.findItem(roadmaps.readRoadmap(backlogDir, p.id), next.id).runId || null, null, 'nothing starts while a failure pauses the roadmap');

  // the owner resumes #1's run from its agent step: a slow turn, it keeps its slot for seconds
  const scale = process.env.CRAFTORIO_MOCK_DELAY_SCALE;
  process.env.CRAFTORIO_MOCK_DELAY_SCALE = '10';
  t.after(() => { process.env.CRAFTORIO_MOCK_DELAY_SCALE = scale; });
  const resumed = await b.api['runs:resume']({ runId, step: 'work' });
  const r = () => roadmaps.readRoadmap(backlogDir, p.id);
  assert.equal(r().state, 'running', 'the resumed run takes its item\'s place and the roadmap runs again');
  assert.equal(roadmaps.findItem(r(), first.id).runId, resumed.runId);
  assert.equal(b.api['runs:active']().length, 1, 'one run of two slots: one slot is free');

  const item = () => roadmaps.findItem(r(), next.id);
  await waitFor(() => !!item()?.runId, 'item #2 to start in the free slot', 5000)
    .catch(() => assert.fail(`the running roadmap stood still with a free slot: item #2 is ${JSON.stringify({ status: item()?.status, runId: item()?.runId || null, error: item()?.error || null })}, ${b.api['runs:active']().length} run(s) of 2 in progress`));
});
