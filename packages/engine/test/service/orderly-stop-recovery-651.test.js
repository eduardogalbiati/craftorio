// #651: an orderly stop (a restart, an update: service.shutdown stops every run) must leave what a crash
// leaves (recover-live-runs-607.test.js). The stop records the turn it cuts as `session.attempt_stopped`
// ("Cancelled") and closes its session before the process exits, with no summary.json: the recovery at the
// next start must still see that turn as cut and give the next one a <previous_attempt> block. A run stopped
// before its first step must start from the beginning by itself, not end "with nothing left to run".
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { setupWorkspace } = require('../../domains/workspace/workspace');
const { createService } = require('../../service');
const { RESUME_WORKFLOW } = require('./helpers');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DEAD_PID = 999999;

async function waitFor(fn, what, ms = 20000) {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(50);
  }
}

const untilIdle = (service) => waitFor(() => service.api['runs:active']().length === 0, 'the service to be idle', 60000);

function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orderly-stop-ws-'));
  const cliHome = fs.mkdtempSync(path.join(os.tmpdir(), 'orderly-stop-cli-home-'));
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

function boot(sc) {
  const service = createService({ host: { trashItem: async () => {}, appVersion: '9.9.9', isPackaged: false, cliHome: sc.cliHome } });
  const events = [];
  service.events.on('run:event', (ev) => {
    events.push(ev);
    if (ev.type === 'approval.requested') setImmediate(() => service.api['approval:resolve']({ runId: ev.run_id, id: ev.approval_id, answer: true }));
  });
  const s = { service, api: service.api, events, down: false };
  sc.services.push(s);
  service.setWorkspace(setupWorkspace(sc.dir, { persist: false }));
  fs.writeFileSync(path.join(service.workspace().workflows, 'fixture-resume.yaml'), RESUME_WORKFLOW);
  return s;
}

async function runToEnd(s) {
  const { runId } = await s.api['run:start']({ file: 'fixture-resume.yaml', inputs: {}, mock: true });
  await waitFor(() => s.events.some((e) => e.type === 'workflow.finished' && e.run_id === runId), `run ${runId} to end`);
  await untilIdle(s.service);
  return { runId, runDir: path.join(s.service.workspace().runs, runId) };
}

const readLines = (runDir) => fs.readFileSync(path.join(runDir, 'events.jsonl'), 'utf8').split('\n').filter(Boolean);
const readEvents = (runDir) => readLines(runDir).map((l) => JSON.parse(l));
const readSummary = (runDir) => JSON.parse(fs.readFileSync(path.join(runDir, 'summary.json'), 'utf8'));
const visits = (summary) => Object.fromEntries(Object.entries(summary.steps).map(([id, s]) => [id, s.visits]));

// What an orderly stop after event `cutIndex` leaves behind: the log up to it plus `extra` (what the stop
// itself wrote before the process exited), no summary.json, a stale owner.json and the active-run marker.
function stopInOrder(ws, runDir, cutIndex, extra = []) {
  const lines = readLines(runDir).slice(0, cutIndex + 1);
  let seq = JSON.parse(lines.at(-1)).seq;
  const ts = new Date().toISOString();
  for (const ev of extra) lines.push(JSON.stringify({ seq: ++seq, ts, run_id: path.basename(runDir), ...ev }));
  fs.writeFileSync(path.join(runDir, 'events.jsonl'), lines.join('\n') + '\n');
  fs.rmSync(path.join(runDir, 'summary.json'), { force: true });
  fs.rmSync(path.join(runDir, 'result.md'), { force: true });
  const beat = new Date(Date.now() - 60000).toISOString();
  fs.writeFileSync(path.join(runDir, 'owner.json'), JSON.stringify({ pid: DEAD_PID, host: os.hostname(), started_at: beat, heartbeat_at: beat }));
  fs.writeFileSync(ws.activeRun, JSON.stringify([{ runId: path.basename(runDir), workflow: 'fixture-resume', mock: true, project: null, title: null }]));
  return lines.length;
}

const indexOf = (events, pred) => {
  const i = events.findIndex(pred);
  assert.ok(i >= 0, 'cut point not found in the recorded log');
  return i;
};

test('an orderly stop in the middle of a turn: the recovery records the turn as cut and the next one gets <previous_attempt>', async (t) => {
  const sc = scratch(t);
  const a = boot(sc);
  const victim = await runToEnd(a);
  const ws = a.service.workspace();
  a.service.shutdown();
  a.down = true;
  const before = readEvents(victim.runDir);
  const answered = indexOf(before, (e) => e.type === 'session.message_received' && e.step_id === 'work');
  const { session_id: sid, turn } = before[answered];
  const opened = before.find((e) => e.type === 'session.opened' && e.session_id === sid);
  // what WorkflowRun#stop writes for the turn it cuts (2026-12-11 log, #567's run): the attempt stopped, its session closed
  const kept = stopInOrder(ws, victim.runDir, answered - 1, [
    { type: 'session.attempt_stopped', session_id: sid, turn, step_id: 'work', attempt: 1, error: 'Cancelled', usage: null, model_calls: 0, cost_usd: null },
    { type: 'session.closed', session_id: sid, status: 'failed', session: { ...opened.session, status: 'failed', closed_at: new Date().toISOString() } },
  ]);

  boot(sc);
  await waitFor(() => fs.existsSync(path.join(victim.runDir, 'summary.json')), 'the recovered run to end');

  const after = readEvents(victim.runDir).slice(kept);
  const recovered = after.find((e) => e.type === 'run.recovered');
  assert.equal(recovered?.step_id, 'work');
  assert.deepEqual(recovered.lost_turns.map((l) => [l.session_id, l.step_id]), [[sid, 'work']], 'the turn the orderly stop cut is recorded as cut');
  const next = after.find((e) => e.type === 'session.message_sent' && e.step_id === 'work');
  assert.ok(next, 'the step that was cut runs its turn again');
  assert.match(next.prompt, /<previous_attempt>/, 'the agent is told what it had already begun');
});

test('a run stopped in order before its first step starts from the beginning by itself', async (t) => {
  const sc = scratch(t);
  const a = boot(sc);
  const victim = await runToEnd(a);
  const ws = a.service.workspace();
  a.service.shutdown();
  a.down = true;
  const before = readEvents(victim.runDir);
  stopInOrder(ws, victim.runDir, indexOf(before, (e) => e.type === 'step.started') - 1);

  boot(sc);
  await waitFor(() => fs.existsSync(path.join(victim.runDir, 'summary.json')), 'the run with no step yet to be recovered and end', 10000);
  const summary = readSummary(victim.runDir);
  assert.equal(summary.status, 'success');
  assert.deepEqual(visits(summary), { plan: 1, approve: 1, work: 1 });
});
