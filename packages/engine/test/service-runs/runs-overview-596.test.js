// #596 one summary of the runs, for every project: what waits for the person (with its question), what is live (title,
// project, the step in plain words, for how long), the last runs ended, one overall state (the gravest first), and
// each run's pull request with its state, read from GitHub / GitLab through a cache and pushed as it changes.
// Acceptance tests, written before the code.
//
// Seams:
// - the service areas built on one small ctx (as run-queue-424.test.js): run-meta.js (withPrState, refreshPr: the PR
//   cache, reading through host.readPrJson, the gh/glab boundary) then runs.js (`active`, runsOverview). A live run
//   is a fake entry of ctx.active; a run's step comes from its 'run:event' (step.started, also written to its
//   events.jsonl); an ended run is a run folder on disk (events.jsonl + summary.json, its PR in a step's output);
// - the whole service (makeService) for the channel, its push and today's channels.
//
// The interface these tests assume (the developer implements it as named):
// - ctx.runsOverview() (sync or async) from service/areas/runs.js, served by the channel `runs:overview`
//   (method `runsOverview`, no params) in service/channels/runs.js → RunsOverview (a @typedef in packages/shared/types.js):
//   { state: 'normal' | 'waiting' | 'failed',
//     waiting: [{ runId, title, projectId, projectName, question (the open gate's message), since (ISO), pr }],
//     live:    [{ runId, title, projectId, projectName, step (the current step's display name), since (ISO start),
//                 elapsedMs (number), pr }],
//     ended:   [{ runId, title, projectId, projectName, status, finishedAt (ISO), pr }] (newest first, the last few only) }
//   A run at an open human gate is in `waiting`, not in `live`. Every project's runs are in it.
// - state: 'failed' when one of the `ended` runs failed, else 'waiting' when a run waits for the person, else 'normal'.
// - pr: null when the run opened none, else { number, url, state } with state one of PR_STATES below once read
//   (GitHub and GitLab); while unread or when the platform cannot be read (no CLI, not signed in): number and url
//   kept, state not one of them (null / 'unknown'), and the summary still answers.
//   GitHub: reviewDecision REVIEW_REQUIRED → waiting_approval; GitLab: detailed_merge_status not_approved → waiting_approval.
// - A reading never asks the platform each time: the PR is read through the cache (refreshed in the background).
// - Pushed: the service event 'runs:changed' (in manifest.js PUSHED_EVENTS) carries the new RunsOverview whenever it
//   changes (a gate opens, a run ends, a PR's state is read).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { setupWorkspace } = require('../../domains/workspace/workspace');
const { GATE_WORKFLOW, gitRepo, makeService, openGateFixture, until } = require('../service/helpers');

const PR_STATES = ['checks_failed', 'checks_running', 'closed', 'conflict', 'merged', 'open', 'waiting_approval'];
const MIN = 60 * 1000;
const iso = (ms) => new Date(ms).toISOString();

// ---- the platform boundary: `gh pr view <n>` / `glab mr view <n>` answer from these fixtures --------------------
const ghPass = [{ name: 'ci', status: 'COMPLETED', conclusion: 'SUCCESS' }];
const GH = {
  open: { state: 'OPEN', isDraft: false, mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', statusCheckRollup: ghPass, reviewDecision: 'APPROVED', latestReviews: [] },
  waiting_approval: { state: 'OPEN', isDraft: false, mergeable: 'MERGEABLE', mergeStateStatus: 'BLOCKED', statusCheckRollup: ghPass, reviewDecision: 'REVIEW_REQUIRED', latestReviews: [] },
  checks_running: { state: 'OPEN', isDraft: false, mergeable: 'MERGEABLE', mergeStateStatus: 'UNSTABLE', statusCheckRollup: [{ name: 'ci', status: 'IN_PROGRESS', conclusion: '' }], reviewDecision: '', latestReviews: [] },
  checks_failed: { state: 'OPEN', isDraft: false, mergeable: 'MERGEABLE', mergeStateStatus: 'UNSTABLE', statusCheckRollup: [{ name: 'ci', status: 'COMPLETED', conclusion: 'FAILURE' }], reviewDecision: '', latestReviews: [] },
  conflict: { state: 'OPEN', isDraft: false, mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY', statusCheckRollup: ghPass, reviewDecision: '', latestReviews: [] },
  merged: { state: 'MERGED', isDraft: false, mergeable: 'UNKNOWN', statusCheckRollup: ghPass, mergeCommit: { oid: 'abc123' } },
  closed: { state: 'CLOSED', isDraft: false, mergeable: 'UNKNOWN', statusCheckRollup: ghPass },
};
const GL = {
  open: { state: 'opened', draft: false, has_conflicts: false, detailed_merge_status: 'mergeable', head_pipeline: { status: 'success' } },
  waiting_approval: { state: 'opened', draft: false, has_conflicts: false, detailed_merge_status: 'not_approved', head_pipeline: { status: 'success' } },
  checks_running: { state: 'opened', draft: false, has_conflicts: false, detailed_merge_status: 'ci_still_running', head_pipeline: { status: 'running' } },
  checks_failed: { state: 'opened', draft: false, has_conflicts: false, detailed_merge_status: 'ci_must_pass', head_pipeline: { status: 'failed' } },
  conflict: { state: 'opened', draft: false, has_conflicts: true, detailed_merge_status: 'conflict', head_pipeline: { status: 'success' } },
  merged: { state: 'merged', draft: false, merge_commit_sha: 'def456', head_pipeline: { status: 'success' } },
  closed: { state: 'closed', draft: false, head_pipeline: { status: 'success' } },
};
// PR numbers: GitHub 101.., GitLab 201.., in PR_STATES order
const ghUrl = (n) => `https://github.com/o/r/pull/${n}`;
const glUrl = (n) => `https://gitlab.com/o/r/-/merge_requests/${n}`;

// A reader standing in for gh / glab: answers `pr view` / `mr view` from `byNumber` (number → JSON), counts those
// calls, and refuses everything else (a reader that cannot answer: the code must cope). offline: every call fails.
function platform({ offline = false } = {}) {
  const byNumber = new Map();
  const reads = new Map(); // number → view calls
  const readPrJson = async (cmd, args) => {
    if (offline) throw new Error(`${cmd} is not installed`);
    const i = args.indexOf('view');
    if (i < 0) throw new Error(`${cmd} ${args[0]}: not in this test`);
    const n = Number(args[i + 1]);
    reads.set(n, (reads.get(n) || 0) + 1);
    const json = byNumber.get(n);
    if (!json) throw new Error(`${cmd}: no pull request ${n}`);
    return structuredClone(json);
  };
  return { byNumber, reads, readPrJson };
}

async function setup(t, { offline = false } = {}) {
  const pf = platform({ offline });
  const { service, api } = makeService(t, { readPrJson: pf.readPrJson });
  const ws = service.workspace();
  const project = async (name) => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), `runs-overview-596-${name}-`));
    t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
    return api['projects:create']({ name, folder });
  };
  const events = new EventEmitter();
  const ctx = { ws, events, host: { readPrJson: pf.readPrJson }, keepInterruptedMarks: () => {} };
  ctx.runFolder = (id) => path.join(ws.runs, id);
  Object.assign(ctx, require('../../service/areas/run-meta')(ctx));
  Object.assign(ctx, require('../../service/areas/runs')(ctx));
  t.after(() => { ctx.stopPrTimer?.(); ctx.stopDispatchTimers?.(); });
  const pushes = [];
  events.on('runs:changed', (o) => pushes.push(o));

  // a live run: at work in `step` (its display name in steps), or at a human `gate`; `pr`: { number, url }
  const live = (runId, { projectId, title = `Title of ${runId}`, step = null, stepName = null, gate = null, pr = null, startedAt = Date.now() - 5 * MIN } = {}) => {
    const dir = path.join(ws.runs, runId);
    fs.mkdirSync(dir, { recursive: true });
    const lines = [{ type: 'workflow.started', ts: iso(startedAt), run_id: runId, workflow: 'fixture-issue', file: 'fixture-issue.yaml', project_id: projectId, inputs: { task: title } }];
    if (step) lines.push({ type: 'step.started', ts: iso(startedAt + 1000), run_id: runId, step_id: step, visit: 1, step_type: 'agent', agent: 'a' });
    if (gate) lines.push({ type: 'approval.requested', ts: gate.requested_at, run_id: runId, ...gate });
    fs.writeFileSync(path.join(dir, 'events.jsonl'), `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`);
    ctx.active.set(runId, {
      runId, projectId, mock: false, status: 'running', prMonitor: null, stackHold: null, slotQueued: false, startedAt,
      issues: [], pr, runDir: dir,
      approvals: new Map(gate ? [[gate.approval_id, {}]] : []), pendingGates: () => (gate ? [gate] : []),
      wf: { metadata: { name: 'fixture-issue' }, steps: [] }, file: 'fixture-issue.yaml', ctx: { steps: {} }, inputs: { task: title }, childRuns: [],
      agentNames: () => ({}), displayNames: () => ({ agents: {}, steps: step && stepName ? { [step]: stepName } : {} }), pauseState: () => null, stop: () => {},
    });
    for (const l of lines.slice(1)) events.emit('run:event', l);
  };
  // an ended run on disk; `pr`: { number, url } opened by one of its steps
  // `resumedFrom`: the run id it resumes
  const ended = (runId, { projectId, status = 'success', finishedAt = Date.now() - 30 * MIN, pr = null, resumedFrom = null } = {}) => {
    const dir = path.join(ws.runs, runId);
    fs.mkdirSync(dir, { recursive: true });
    const started = finishedAt - 20 * MIN;
    const lines = [{ type: 'workflow.started', ts: iso(started), run_id: runId, workflow: 'fixture-issue', file: 'fixture-issue.yaml', project_id: projectId, inputs: { task: `Task of ${runId}` }, ...(resumedFrom ? { resumed_from: { run_id: resumedFrom } } : {}) }];
    if (pr) lines.push({ type: 'step.finished', ts: iso(finishedAt - MIN), run_id: runId, step_id: 'open_pr', visit: 1, status: 'success', output: { pr_url: pr.url, pr_number: pr.number } });
    fs.writeFileSync(path.join(dir, 'events.jsonl'), `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`);
    fs.writeFileSync(path.join(dir, 'summary.json'), JSON.stringify({
      run_id: runId, workflow: 'fixture-issue', status, project_id: projectId, mock: false, sessions: [], progress: [],
      started_at: iso(started), finished_at: iso(finishedAt), duration_ms: 20 * MIN,
    }));
  };
  // a run folder with no end (no summary.json) this process does not run: `owner` alive in another app process
  // (running elsewhere), none: the app closed in its middle (interrupted)
  const unfinished = (runId, { projectId, step = null, owner = false, startedAt = Date.now() - 10 * MIN } = {}) => {
    const dir = path.join(ws.runs, runId);
    fs.mkdirSync(dir, { recursive: true });
    const lines = [{ type: 'workflow.started', ts: iso(startedAt), run_id: runId, workflow: 'fixture-issue', file: 'fixture-issue.yaml', project_id: projectId, inputs: { task: `Task of ${runId}` } }];
    if (step) lines.push({ type: 'step.started', ts: iso(startedAt + 1000), run_id: runId, step_id: step, visit: 1, step_type: 'agent', agent: 'a' });
    fs.writeFileSync(path.join(dir, 'events.jsonl'), `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`);
    if (owner) fs.writeFileSync(path.join(dir, 'owner.json'), JSON.stringify({ pid: 424242, host: 'another-machine-596', started_at: iso(startedAt), heartbeat_at: iso(Date.now()) }));
  };
  const overview = async () => {
    assert.equal(typeof ctx.runsOverview, 'function', 'ctx.runsOverview() is the summary of the runs');
    return ctx.runsOverview();
  };
  return { service, api, ws, ctx, events, pf, project, live, ended, unfinished, overview, pushes };
}

const gate = (id, message) => ({ approval_id: `${id}:1`, step_id: 'review', message, choices: [], requested_at: iso(Date.now() - 2 * MIN) });
const ids = (list) => (list || []).map((x) => x.runId).sort().join(' ');
const prOf = (o, runId) => [...(o.waiting || []), ...(o.live || []), ...(o.ended || [])].find((x) => x.runId === runId)?.pr;

// ---- the shape and the overall state ------------------------------------------------------------------------
test('#596 no run at all: the summary is empty and its state is normal', async (t) => {
  const s = await setup(t);
  const o = await s.overview();
  assert.deepEqual([o.state, o.waiting, o.live, o.ended], ['normal', [], [], []]);
});

test('#596 several projects: every project\'s live and ended runs are in one summary, each with its project', async (t) => {
  const s = await setup(t);
  const a = await s.project('alpha');
  const b = await s.project('beta');
  s.live('20261210-100000-aaaaaaaa', { projectId: a.id });
  s.live('20261210-100100-bbbbbbbb', { projectId: b.id });
  s.ended('20261209-100000-cccccccc', { projectId: a.id });
  s.ended('20261209-110000-dddddddd', { projectId: b.id });
  const o = await s.overview();
  const line = (x) => `${x.runId}|${x.projectId}|${x.projectName}`;
  assert.deepEqual(
    [o.state, o.live.map(line).sort(), o.ended.map(line).sort()],
    ['normal',
      [`20261210-100000-aaaaaaaa|${a.id}|alpha`, `20261210-100100-bbbbbbbb|${b.id}|beta`],
      [`20261209-100000-cccccccc|${a.id}|alpha`, `20261209-110000-dddddddd|${b.id}|beta`]],
  );
});

test('#596 a live run gives its title, the step in plain words and for how long it has been going', async (t) => {
  const s = await setup(t);
  const p = await s.project('alpha');
  const startedAt = Date.now() - 7 * MIN;
  s.live('20261210-100000-aaaaaaaa', { projectId: p.id, title: 'Import the project', step: 'develop', stepName: 'Develop the change', startedAt });
  const o = await s.overview();
  const r = o.live.find((x) => x.runId === '20261210-100000-aaaaaaaa');
  assert.equal(typeof r?.title, 'string');
  assert.ok(r.title.length > 0);
  assert.equal(r.step, 'Develop the change');
  assert.equal(Date.parse(r.since), startedAt);
  assert.ok(r.elapsedMs >= 7 * MIN - 1000 && r.elapsedMs < 9 * MIN, `elapsedMs ${r.elapsedMs}`);
});

test('#596 one run waiting at a human gate: it is in `waiting` with its question, not in `live`, and the state is waiting', async (t) => {
  const s = await setup(t);
  const p = await s.project('alpha');
  s.live('20261210-100000-aaaaaaaa', { projectId: p.id, gate: gate('a', 'Approve the plan?') });
  s.live('20261210-100100-bbbbbbbb', { projectId: p.id, step: 'develop' });
  s.ended('20261209-100000-cccccccc', { projectId: p.id, status: 'success' });
  const o = await s.overview();
  const w = o.waiting.find((x) => x.runId === '20261210-100000-aaaaaaaa');
  assert.deepEqual(
    [o.state, ids(o.waiting), ids(o.live), w?.question, w?.projectId],
    ['waiting', '20261210-100000-aaaaaaaa', '20261210-100100-bbbbbbbb', 'Approve the plan?', p.id],
  );
  assert.ok(!Number.isNaN(Date.parse(w.since)));
});

test('#596 one run failed: the state is failed, graver than a run that waits', async (t) => {
  const s = await setup(t);
  const p = await s.project('alpha');
  s.live('20261210-100000-aaaaaaaa', { projectId: p.id, gate: gate('a', 'Approve the plan?') });
  s.ended('20261209-100000-cccccccc', { projectId: p.id, status: 'failed' });
  const o = await s.overview();
  const e = o.ended.find((x) => x.runId === '20261209-100000-cccccccc');
  assert.deepEqual([o.state, e?.status, o.waiting.length], ['failed', 'failed', 1]);
});

test('#596 the ended runs are the last ones, newest first', async (t) => {
  const s = await setup(t);
  const p = await s.project('alpha');
  const now = Date.now();
  for (let i = 0; i < 25; i++) s.ended(`20261209-1${String(i).padStart(5, '0')}-eeeeeeee`, { projectId: p.id, finishedAt: now - (25 - i) * MIN });
  const o = await s.overview();
  const times = o.ended.map((x) => Date.parse(x.finishedAt));
  assert.ok(o.ended.length > 0 && o.ended.length < 25, `ended: ${o.ended.length} of 25`);
  assert.equal(o.ended[0].runId, '20261209-100024-eeeeeeee');
  assert.deepEqual(times, [...times].sort((x, y) => y - x));
});

// ---- each run's pull request ----------------------------------------------------------------------------------
for (const [name, fixtures, url, base] of [['GitHub', GH, ghUrl, 101], ['GitLab', GL, glUrl, 201]]) {
  test(`#596 ${name}: each run's pull request gives its number, address and state, in each state`, async (t) => {
    const s = await setup(t);
    const p = await s.project('alpha');
    PR_STATES.forEach((state, i) => {
      const number = base + i;
      s.pf.byNumber.set(number, { number, iid: number, url: url(number), web_url: url(number), ...fixtures[state] });
      s.live(`20261210-1000${String(i).padStart(2, '0')}-${state.slice(0, 8).padEnd(8, 'x')}`, { projectId: p.id, step: 'pr_monitor', pr: { number, url: url(number) } });
    });
    const want = PR_STATES.map((state, i) => `${base + i}|${url(base + i)}|${state}`);
    const got = async () => {
      const o = await s.overview();
      return [...o.live, ...o.waiting].map((x) => x.pr).filter(Boolean).map((pr) => `${pr.number}|${pr.url}|${pr.state}`).sort();
    };
    let last = [];
    for (let i = 0; i < 100; i++) { last = await got(); if (last.join() === want.join()) break; await new Promise((r) => setTimeout(r, 50)); }
    assert.deepEqual(last, want);
  });
}

test('#596 an ended run keeps its pull request (merged) in the summary', async (t) => {
  const s = await setup(t);
  const p = await s.project('alpha');
  s.pf.byNumber.set(105, { number: 105, url: ghUrl(105), ...GH.merged });
  s.ended('20261209-100000-cccccccc', { projectId: p.id, pr: { number: 105, url: ghUrl(105) } });
  let pr = null;
  for (let i = 0; i < 100; i++) { pr = prOf(await s.overview(), '20261209-100000-cccccccc'); if (pr?.state === 'merged') break; await new Promise((r) => setTimeout(r, 50)); }
  assert.deepEqual([pr?.number, pr?.url, pr?.state], [105, ghUrl(105), 'merged']);
});

test('#596 a run that opened no pull request has pr null', async (t) => {
  const s = await setup(t);
  const p = await s.project('alpha');
  s.live('20261210-100000-aaaaaaaa', { projectId: p.id, step: 'develop' });
  assert.equal(prOf(await s.overview(), '20261210-100000-aaaaaaaa'), null);
});

test('#596 readings do not ask the platform each time: the pull request is read once, then kept', async (t) => {
  const s = await setup(t);
  const p = await s.project('alpha');
  s.pf.byNumber.set(101, { number: 101, url: ghUrl(101), ...GH.open });
  s.live('20261210-100000-aaaaaaaa', { projectId: p.id, step: 'pr_monitor', pr: { number: 101, url: ghUrl(101) } });
  for (let i = 0; i < 100 && prOf(await s.overview(), '20261210-100000-aaaaaaaa')?.state !== 'open'; i++) await new Promise((r) => setTimeout(r, 50));
  const before = s.pf.reads.get(101) || 0;
  for (let i = 0; i < 10; i++) await s.overview();
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual([prOf(await s.overview(), '20261210-100000-aaaaaaaa')?.state, before >= 1, s.pf.reads.get(101) || 0], ['open', true, before]);
});

test('#596 no platform connected: the summary still answers and each pull request keeps its number and address, with no state', async (t) => {
  const s = await setup(t, { offline: true });
  const p = await s.project('alpha');
  s.live('20261210-100000-aaaaaaaa', { projectId: p.id, step: 'pr_monitor', pr: { number: 101, url: ghUrl(101) } });
  s.live('20261210-100100-bbbbbbbb', { projectId: p.id, gate: gate('b', 'Merge it?'), pr: { number: 201, url: glUrl(201) } });
  await s.overview();
  await new Promise((r) => setTimeout(r, 200)); // the background reads fail meanwhile
  const o = await s.overview();
  const a = prOf(o, '20261210-100000-aaaaaaaa');
  const b = prOf(o, '20261210-100100-bbbbbbbb');
  assert.deepEqual(
    [o.state, a?.number, a?.url, PR_STATES.includes(a?.state), b?.number, b?.url, PR_STATES.includes(b?.state)],
    ['waiting', 101, ghUrl(101), false, 201, glUrl(201), false],
  );
});

// ---- pushed as it changes ---------------------------------------------------------------------------------------
test('#596 pushed as it changes: a gate that opens, then a pull request read, each push the new summary on runs:changed', async (t) => {
  const s = await setup(t);
  const p = await s.project('alpha');
  await s.overview();
  s.live('20261210-100000-aaaaaaaa', { projectId: p.id, gate: gate('a', 'Approve the plan?') });
  await until(() => s.pushes.some((o) => o?.state === 'waiting' && o.waiting?.some((w) => w.question === 'Approve the plan?')));
  s.pf.byNumber.set(103, { number: 103, url: ghUrl(103), ...GH.checks_failed });
  s.live('20261210-100100-bbbbbbbb', { projectId: p.id, step: 'pr_monitor', pr: { number: 103, url: ghUrl(103) } });
  await s.overview(); // a reading may start the PR's first read; its result comes by a push
  await until(() => s.pushes.some((o) => prOf(o, '20261210-100100-bbbbbbbb')?.state === 'checks_failed'));
});

test('#596 pushed as it changes: a run that ends moves to `ended`', async (t) => {
  const s = await setup(t);
  const p = await s.project('alpha');
  s.live('20261210-100000-aaaaaaaa', { projectId: p.id, step: 'develop' });
  await s.overview();
  s.ctx.active.delete('20261210-100000-aaaaaaaa');
  s.ended('20261210-100000-aaaaaaaa', { projectId: p.id, status: 'failed', finishedAt: Date.now() });
  s.events.emit('run:event', { type: 'workflow.finished', ts: iso(Date.now()), run_id: '20261210-100000-aaaaaaaa', status: 'failed' });
  await until(() => s.pushes.some((o) => o?.state === 'failed' && !o.live.length && o.ended.some((e) => e.runId === '20261210-100000-aaaaaaaa')));
});

// ---- the channel, through the whole service ---------------------------------------------------------------------
test('#596 the runs:overview channel answers on an empty workspace, and runs:changed is relayed to the windows', async (t) => {
  const { service, api } = makeService(t);
  assert.equal(typeof api['runs:overview'], 'function', 'channel runs:overview');
  // the preload exposes the push by its manifest entry (as run:meta's onRunMeta)
  const entry = service.manifest.find((e) => e.event === 'runs:changed');
  assert.equal(entry?.method, 'onRunsChanged');
  const o = await api['runs:overview']();
  assert.deepEqual([o.state, o.waiting, o.live, o.ended], ['normal', [], [], []]);
  const { PUSHED_EVENTS } = require('../../service/manifest');
  assert.ok(PUSHED_EVENTS.includes('runs:changed'), 'runs:changed is pushed to every window');
});

test('#596 a real (simulated) run at its gate is pushed as waiting with its question, and today\'s channels still answer', async (t) => {
  const { service, api } = makeService(t);
  const repo = gitRepo(t);
  fs.writeFileSync(path.join(service.workspace().workflows, 'gate-fixture.yaml'), GATE_WORKFLOW);
  const pushes = [];
  service.events.on('runs:changed', (o) => pushes.push(o));
  const ev = await openGateFixture(t, service, api, repo);
  await until(() => pushes.some((o) => o?.waiting?.some((w) => w.runId === ev.run_id && w.question === 'Try it?')));
  const o = await api['runs:overview']();
  assert.deepEqual([o.state, o.waiting.map((w) => w.runId), o.waiting[0]?.question], ['waiting', [ev.run_id], 'Try it?']);
  // what must not change: the lists of today and their channels
  const active = api['runs:active']();
  assert.deepEqual(active.map((r) => [r.runId, r.waiting, r.gates?.[0]?.message]), [[ev.run_id, 1, 'Try it?']]);
  const list = await api['runs:list']({});
  assert.ok(list && typeof list === 'object');
});

test('#596 the summary\'s type is declared in packages/shared/types.js (RunsOverview)', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../../shared/types.js'), 'utf8');
  assert.match(src, /@typedef[^@]*?\bRunsOverview\b/);
});

// ---- review round 1: what the fix commit (442f0fe33) changed ----------------------------------------------------
test('#596 a pull request whose state changes on the platform: after run:meta, the new state is pushed without another reading', async (t) => {
  const s = await setup(t);
  const p = await s.project('alpha');
  const runId = '20261210-100000-aaaaaaaa';
  const pr = { number: 103, url: ghUrl(103) };
  s.pf.byNumber.set(103, { number: 103, url: ghUrl(103), ...GH.checks_running });
  s.live(runId, { projectId: p.id, step: 'pr_monitor', pr });
  await s.overview();
  await until(() => s.pushes.some((o) => prOf(o, runId)?.state === 'checks_running'));
  s.pf.byNumber.set(103, { number: 103, url: ghUrl(103), ...GH.checks_failed });
  // the lists' cache read it again (run-meta refreshLivePr) and pushed the run's meta: no runs:overview call after it
  s.events.emit('run:meta', { runId, pr: { ...pr, state: 'failing' } });
  await until(() => s.pushes.some((o) => prOf(o, runId)?.state === 'checks_failed'));
});

test('#596 a failed run that a later run resumes no longer makes the state failed (pushed when the resuming run starts)', async (t) => {
  const s = await setup(t);
  const p = await s.project('alpha');
  s.ended('20261209-100000-ffffffff', { projectId: p.id, status: 'failed' });
  assert.equal((await s.overview()).state, 'failed');
  s.ended('20261210-090000-rrrrrrrr', { projectId: p.id, status: 'success', finishedAt: Date.now() - MIN, resumedFrom: '20261209-100000-ffffffff' });
  s.events.emit('run:event', { type: 'workflow.started', ts: iso(Date.now()), run_id: '20261210-090000-rrrrrrrr', resumed_from: { run_id: '20261209-100000-ffffffff' } });
  await until(() => s.pushes.some((o) => o?.state === 'normal'));
  assert.equal((await s.overview()).state, 'normal');
});

test('#596 an interrupted run (no end, nobody runs it) is in `ended` with no finishedAt and makes the state failed, until a run resumes it', async (t) => {
  const s = await setup(t);
  const p = await s.project('alpha');
  s.unfinished('20261209-100000-iiiiiiii', { projectId: p.id, step: 'develop' });
  const o = await s.overview();
  const e = o.ended.find((x) => x.runId === '20261209-100000-iiiiiiii');
  assert.deepEqual([o.state, e?.finishedAt, o.live.length], ['failed', null, 0]);
  s.ended('20261210-090000-rrrrrrrr', { projectId: p.id, status: 'success', finishedAt: Date.now() - MIN, resumedFrom: '20261209-100000-iiiiiiii' });
  s.events.emit('run:event', { type: 'workflow.finished', ts: iso(Date.now()), run_id: '20261210-090000-rrrrrrrr', status: 'success' });
  await until(() => s.pushes.some((o2) => o2?.state === 'normal'));
});

test('#596 a run in progress in another app process is live, with the step it is in', async (t) => {
  const s = await setup(t);
  const p = await s.project('alpha');
  const startedAt = Date.now() - 10 * MIN;
  s.unfinished('20261210-100000-oooooooo', { projectId: p.id, step: 'write_tests', owner: true, startedAt });
  const o = await s.overview();
  const r = o.live.find((x) => x.runId === '20261210-100000-oooooooo');
  assert.deepEqual([o.state, o.ended.length, r?.projectId, r?.step, Date.parse(r?.since)], ['normal', 0, p.id, 'write tests', startedAt]);
});

test('#596 a run ending while the run folders are being read is not missed by the next reading', async (t) => {
  const s = await setup(t);
  const p = await s.project('alpha');
  s.ended('20261209-100000-cccccccc', { projectId: p.id });
  const first = s.ctx.runsOverview(); // its read of the run folders is under way
  s.ended('20261210-100000-nnnnnnnn', { projectId: p.id, status: 'failed', finishedAt: Date.now() });
  s.events.emit('run:event', { type: 'workflow.finished', ts: iso(Date.now()), run_id: '20261210-100000-nnnnnnnn', status: 'failed' });
  await first;
  const o = await s.overview();
  assert.deepEqual([o.state, o.ended.some((e) => e.runId === '20261210-100000-nnnnnnnn')], ['failed', true]);
});

test('#596 another workspace: the previous workspace\'s ended runs are not in the summary', async (t) => {
  const { service, api } = makeService(t);
  const runsDir = service.workspace().runs;
  const dir = path.join(runsDir, '20261209-100000-cccccccc');
  fs.mkdirSync(dir, { recursive: true });
  const at = Date.now() - 30 * MIN;
  fs.writeFileSync(path.join(dir, 'events.jsonl'), `${JSON.stringify({ type: 'workflow.started', ts: iso(at), run_id: '20261209-100000-cccccccc', workflow: 'fixture-issue', file: 'fixture-issue.yaml', inputs: { task: 'x' } })}\n`);
  fs.writeFileSync(path.join(dir, 'summary.json'), JSON.stringify({ run_id: '20261209-100000-cccccccc', workflow: 'fixture-issue', status: 'failed', mock: false, sessions: [], progress: [], started_at: iso(at), finished_at: iso(at + MIN), duration_ms: MIN }));
  const before = await api['runs:overview']();
  assert.deepEqual([before.state, before.ended.map((e) => e.runId)], ['failed', ['20261209-100000-cccccccc']]);
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'runs-overview-596-ws2-'));
  t.after(() => fs.rmSync(other, { recursive: true, force: true }));
  service.setWorkspace(setupWorkspace(other, { persist: false }));
  const after = await api['runs:overview']();
  assert.deepEqual([after.state, after.ended], ['normal', []]);
});
