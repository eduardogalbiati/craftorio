// #640 the roadmap service checks every planned item's expected files against the project's main branch after a merge
// and once more right before a start, rebuilds the order, and only then starts items. Acceptance test, written before
// the code.
// Seams: the area built from a small ctx, as roadmap-slots-381.test.js, over a project whose folder is a real git
// repository; dispatchRoadmaps (what follows every merge and precedes every start) and roadmapView (the screen).
// ctx.startWorkflowRun is a stub at the run boundary: it only records the run on disk as one at work (events.jsonl with
// its worktree.ready, owner.json), so the item reads as running; no workflow ever runs.
// The interface this test assumes: item.fileMap = { files, changes, review } on the stored and the shown roadmap;
// `fileOrder` ({ waits, changes, clashes }) and `freeLane` ({ offers, why }) on the shown one; a roadmap still `planned` is checked too and starts nothing.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { commit, git } = require('../worktree-helpers');
const { claimRun } = require('../../domains/run/run-owner');
const roadmaps = require('../../domains/roadmap/roadmap');
const { ISSUE_WORKFLOW, makeService, roadmapIssue, roadmapProject } = require('../service/helpers');

const text = (name) => `${Array.from({ length: 40 }, (_, n) => `${name} line ${n}: ${name.length * 31 + n * 7}`).join('\n')}\n`;
const expected = (...lines) => `## Expected files\n${lines.map((l) => `- ${l}: change it`).join('\n')}\n`;

/** A project with a git folder and one stage: issue n + 1 expects `lists[n]` (the lines of its `## Expected files`). */
async function setup(t, lists, { files, state = 'running' }) {
  const { service, api } = makeService(t);
  const ws = service.workspace();
  fs.writeFileSync(path.join(ws.workflows, 'fixture-issue.yaml'), ISSUE_WORKFLOW);
  const p = await roadmapProject(api, ws, t, [], 'files-640');
  const repo = p.folder;
  git(repo, 'init', '-q');
  fs.mkdirSync(path.join(repo, 'src'));
  for (const f of files) commit(repo, f, text(f));
  const issues = lists.map((lines, n) => ({ ...roadmapIssue(n + 1), body: expected(...lines) }));
  const cacheFile = path.join(ws.backlog, `${p.id}.json`);
  fs.writeFileSync(cacheFile, JSON.stringify({ projectId: p.id, platform: 'github', repo: 'https://github.com/o/r', issues }));
  roadmaps.saveStages(ws.backlog, p.id, [
    { items: issues.map((i) => ({ workflow: 'fixture-issue.yaml', number: i.number, mock: true, inputs: { mode: 'local' } })) },
  ], { issues });
  if (state === 'running') roadmaps.setState(ws.backlog, p.id, 'running', { simulated: true, stage: null });

  const starts = [];
  const env = { slots: 9 }; // how many runs may start
  // a run at work in a worktree of the repository, as the engine records it
  const recordRun = (runId) => {
    const runDir = path.join(ws.runs, runId);
    const owner = claimRun(runDir);
    t.after(() => owner.release());
    const dir = path.join(ws.root, `wt-${runId}`);
    git(repo, 'worktree', 'add', '-q', '-b', `run/${runId}`, dir, 'main');
    const ts = new Date().toISOString();
    fs.writeFileSync(path.join(runDir, 'events.jsonl'), [
      { ts, type: 'workflow.started', workflow: 'fixture-issue', file: 'fixture-issue.yaml', mock: true, project_id: p.id, inputs: {} },
      { ts, type: 'worktree.ready', dir, work_dir: dir, repo, base: 'main', ref: 'main', commit: git(repo, 'rev-parse', 'main'), reused: false, recreated: false },
    ].map((e) => `${JSON.stringify(e)}\n`).join(''));
    return dir;
  };
  const worktrees = new Map(); // issue number -> its run's worktree
  const area = require('../../service/areas/roadmap')({
    ws,
    active: new Map(),
    slotProblem: () => (starts.length < env.slots ? '' : `All ${env.slots} slots are in use`),
    memoryHold: async () => '',
    budgetBlock: () => null,
    refillRoadmap: () => {},
    roadmapRelease: async () => false,
    appUpdateEvent: () => false,
    localRunTarget: () => null,
    runAlive: () => false,
    projectWorkflowFile: (id, file) => path.join(ws.workflows, file),
    notify: () => {},
    events: { emit: () => {} },
    withPrState: (pr) => ({ ...pr, state: 'open' }),
    refreshPr: async (pr) => ({ ...pr, state: 'open' }),
    startWorkflowRun: async ({ issues: [{ number }] }) => {
      const runId = `20261211-130000-files640-${number}`;
      starts.push(number);
      worktrees.set(number, recordRun(runId));
      return { runId };
    },
  });
  return {
    repo, starts, env, worktrees,
    dispatch: () => area.dispatchRoadmaps({ readPrs: false }),
    view: () => area.roadmapView(p.id),
    shown: (number) => area.roadmapView(p.id).stages[0].items.find((x) => x.number === number),
    stored: () => roadmaps.readRoadmap(ws.backlog, p.id).stages[0].items,
    cached: () => JSON.parse(fs.readFileSync(cacheFile, 'utf8')).issues,
    cache: (list) => fs.writeFileSync(cacheFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(cacheFile, 'utf8')), issues: list })),
  };
}

function rename(repo, from, to) {
  git(repo, 'mv', from, to);
  git(repo, 'commit', '-q', '-m', `${from} -> ${to}`);
}
function remove(repo, file) {
  git(repo, 'rm', '-q', file);
  git(repo, 'commit', '-q', '-m', `delete ${file}`);
}

test('#640 a roadmap not started yet: a file renamed on main shows its new path, the issue\'s text stays, nothing starts', async (t) => {
  const s = await setup(t, [['`src/old.js`']], { files: ['src/old.js'], state: 'planned' });
  rename(s.repo, 'src/old.js', 'src/new.js');
  await s.dispatch();
  assert.deepEqual(s.shown(1).fileMap, { files: ['src/new.js'], changes: [{ kind: 'moved', from: 'src/old.js', to: ['src/new.js'] }], review: [] });
  const body = '## Expected files\n- `src/old.js`: change it\n';
  assert.deepEqual([s.stored()[0].body, s.cached()[0].body, s.starts], [body, body, []]);
});

test('#640 two items that share a file only since a merge between two dispatches: the first starts, the second waits for it', async (t) => {
  const s = await setup(t, [['`src/old.js`'], ['`src/new.js` (new)']], { files: ['src/old.js'] });
  s.env.slots = 0;
  await s.dispatch();
  rename(s.repo, 'src/old.js', 'src/new.js');
  s.env.slots = 9;
  await s.dispatch();
  assert.deepEqual([s.starts, s.shown(1).status, s.shown(2).waitReason], [[1], 'running', 'waits for #1: same file new.js']);
});

test('#640 right before a start, an item whose file is gone from main does not start beside another, and says why', async (t) => {
  const s = await setup(t, [['`src/a.js`'], ['`src/lost.js`']], { files: ['src/a.js', 'src/lost.js'] });
  s.env.slots = 0;
  await s.dispatch();
  remove(s.repo, 'src/lost.js');
  s.env.slots = 9;
  await s.dispatch();
  const { waitReason = '', fileMap } = s.shown(2);
  assert.deepEqual([s.starts, fileMap?.review, waitReason.includes('files to review'), waitReason.includes('lost.js')], [[1], ['src/lost.js'], true, true]);
});

test('#640 after a merge the roadmap shows what changed in its order, still there after a dispatch with nothing new on main', async (t) => {
  const s = await setup(t, [['`src/old.js`'], ['`src/new.js` (new)']], { files: ['src/old.js'], state: 'planned' });
  await s.dispatch();
  const before = s.view().fileOrder?.waits;
  rename(s.repo, 'src/old.js', 'src/new.js');
  await s.dispatch();
  await s.dispatch();
  const { waits = [], changes = [] } = s.view().fileOrder || {};
  assert.deepEqual(
    [before, waits.map((w) => [w.number, w.waitsFor]), changes.map((c) => [c.number, c.waitsFor, c.change])],
    [[], [[2, 1]], [[2, 1, 'added']]],
  );
});

test('#640 while an item waits, the roadmap offers a small backlog issue that meets nothing at work, and does not start it', async (t) => {
  const s = await setup(t, [['`src/a.js`'], ['`src/a.js`']], { files: ['src/a.js', 'src/small.js'] });
  const small = { ...roadmapIssue(9), labels: ['complexity:1'], body: expected('`src/small.js`') };
  s.cache([...s.cached(), small]);
  await s.dispatch();
  const offers = s.view().freeLane?.offers.map((o) => o.number);
  assert.deepEqual([s.starts, offers], [[1], [9]]);
});

test('#640 an item waits for a running one that committed a change to its file, though no list says so', async (t) => {
  const s = await setup(t, [['`src/a.js`'], ['`src/x.js`']], { files: ['src/a.js', 'src/x.js'] });
  s.env.slots = 1;
  await s.dispatch();
  commit(s.worktrees.get(1), 'src/x.js', 'changed by the run\n');
  s.env.slots = 9;
  await s.dispatch();
  assert.deepEqual([s.starts, s.shown(2).waitReason], [[1], 'waits for #1: same file x.js']);
});
