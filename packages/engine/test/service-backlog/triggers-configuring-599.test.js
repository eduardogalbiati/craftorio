// #599: a project in configuration (its onboarding not finished) is not active: its triggers start no run, and
// its repository is not polled. Acceptance tests, written before the code (the setup follows
// triggers-area-568.test.js: a fake gh, a ctx recording the starts).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const workspace = require('../../domains/workspace/workspace');
const issues = require('../../domains/backlog/issues');

const loadArea = () => require('../../service/areas/triggers');

const ID = 'acme-app';
const LABEL_RULE = { on: 'issue_labeled', label: 'ready', workflow: 'feature', inputs: { issues: ['{{ event.issue.number }}'] } };
const MANIFEST = { workflows: [{ name: 'feature' }], triggers: [LABEL_RULE], triggerErrors: [], refusedTriggers: [] };
const LABELED = { id: 9001, event: 'labeled', label: { name: 'ready' }, created_at: '2099-01-01T00:00:00Z', issue: { number: 42, html_url: 'https://github.com/acme/app/issues/42' } };

// a workspace with project acme-app (GitHub), its triggers on, `extra` on its record, an issue labelled `ready`
function setup(t, extra) {
  const before = process.env.CRAFTORIO_SIMULATION_ONLY;
  delete process.env.CRAFTORIO_SIMULATION_ONLY; // the starts are recorded by the fake ctx, nothing runs
  t.after(() => { if (before === undefined) delete process.env.CRAFTORIO_SIMULATION_ONLY; else process.env.CRAFTORIO_SIMULATION_ONLY = before; });
  t.mock.method(console, 'error', () => {});
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'triggers-599-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ws = workspace.setupWorkspace(path.join(dir, 'ws'), { persist: false });
  fs.writeFileSync(path.join(ws.projects, `${ID}.json`), JSON.stringify({ name: ID, folder: path.join(dir, 'repo'), repo: 'https://github.com/acme/app', ...extra }));
  workspace.writeSettings(ws, { triggers: { enabled: { [ID]: true }, intervalMinutes: 2 } });
  const polls = [];
  t.mock.method(issues, 'execCli', async (name, args) => {
    if (args[0] !== 'api') return '';
    polls.push(args[1]);
    if (args[1].includes('/issues/events')) return JSON.stringify([LABELED]);
    if (args[1].includes('/actions/runs')) return JSON.stringify({ total_count: 0, workflow_runs: [] });
    return '[]';
  });
  const starts = [];
  const ctx = {
    ws,
    headManifest: () => ({ head: 'abc123', manifest: MANIFEST }),
    repositoryWorkflows: () => ({ items: [] }),
    budgetBlock: () => null,
    slotProblem: () => null,
    runFolder: (runId) => path.join(dir, 'runs', runId),
    startWorkflowRun: async (opts) => {
      starts.push(opts);
      const runId = `run-${starts.length}`;
      fs.mkdirSync(path.join(dir, 'runs', runId), { recursive: true });
      return { runId, runDir: path.join(dir, 'runs', runId) };
    },
  };
  const area = loadArea()(ctx);
  t.after(() => area.stopTriggers());
  return { area, starts, polls };
}

const flush = async () => { for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r)); };

async function tick(t, area) {
  t.mock.timers.enable({ apis: ['setInterval'] });
  area.watchTriggers();
  t.mock.timers.tick(30000);
  await flush();
}

test('#599 a labelled issue starts no run on a project in configuration, and its repository is not polled', async (t) => {
  const { area, starts, polls } = setup(t, { onboarding: { step: 'review', picks: {}, finished: false } });
  await tick(t, area);
  assert.deepEqual({ starts: starts.length, polls: polls.length }, { starts: 0, polls: 0 });
});

test('#599 once its onboarding is finished, the project\'s trigger starts its run', async (t) => {
  const { area, starts } = setup(t, { onboarding: { step: 'review', picks: {}, finished: true } });
  await tick(t, area);
  assert.equal(starts.length, 1);
});
