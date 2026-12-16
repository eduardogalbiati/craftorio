// #938 the screen issues filed from a signed plan link the mockups their requirements cite: the Documents channels with a
// real mock WorkflowRun, an isolated local backlog and the documents committed in a folder without a remote. The model's
// answer is the one of the reported run: a bare file name (R2), "names no image" (R11) and nothing at all (R31).
require('../../domains/run').useRunComposition();
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');
const { readLocalIssues } = require('../../domains/backlog/local-backlog');
const { layout } = require('../../domains/workspace');
const { issueMockups } = require('../../engine/ui-review-checks');
const { WorkflowRun } = require('../../engine/workflow');
const docs = require('../../fronts/plan/channels/docs');
const { gitOut } = require('../../service/common');
const { repoFromTemplate } = require('../helpers/git-fixture');

const PROJECT = 'accounts';
const ITEM = 'accounts-screens';
const FOLDER = `docs/work/${ITEM}`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const SPEC = [
  '## Requirements',
  '**R1. Account data.** The service lists the accounts.',
  '**R2. Account list.** The list follows [Normal-contas-desktop.png].',
  '**R11. Account details.** The details open from the list of `Normal-contas-desktop.png`.',
  '**R31. Exclusive account.** The menu follows [Exclusiva-menu.png](images/Exclusiva-menu.png).',
].join('\n\n');

const issue = (key, requirement, said) => ({
  key, title: `Deliver ${key}`, complexity: 2, impact: 3, labels: ['enhancement'], requirements: [requirement], depends_on: [],
  expected_files: [{ path: `src/${key}.js`, certainty: 'certain' }],
  body: `${requirement}. ${said}\n\n## Expected files\n\n## Tasks\n\n- [ ] Verify ${key}.`,
});
const answer = () => ({
  stages: [{ phase: 'surfaces', name: 'Account screens', issues: [
    issue('data', 'R1', 'People get their accounts.'),
    issue('list', 'R2', 'The list follows the mockup `Normal-contas-desktop.png`.'),
    issue('details', 'R11', 'R11 names no image.'),
    issue('menu', 'R31', 'People choose the exclusive account.'),
  ] }],
  questions: [],
});

function setup(t, { images }) {
  const env = { CRAFTORIO_SIMULATION_ONLY: '1', CRAFTORIO_MOCK_DELAY_SCALE: '0.01' };
  for (const [name, value] of Object.entries(env)) {
    const before = process.env[name];
    process.env[name] = value;
    t.after(() => { if (before === undefined) delete process.env[name]; else process.env[name] = before; });
  }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plan-mockups-938-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  const ws = layout(root);
  const folder = repoFromTemplate(t);
  for (const dir of [ws.projects, ws.runs, ws.skills]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(ws.projects, `${PROJECT}.json`), JSON.stringify({ name: 'Accounts', folder, runDefaults: { base_branch: 'main' } }));
  const itemDir = path.join(folder, ...FOLDER.split('/'));
  fs.mkdirSync(path.join(itemDir, 'images'), { recursive: true });
  for (const name of images) fs.writeFileSync(path.join(itemDir, 'images', name), PNG);
  const documents = { intent: '## Problem\n\nPeople cannot see their accounts.', spec: SPEC, plan: '## Order of work\n\n1. Add the account screens.' };
  for (const [doc, body] of Object.entries(documents)) {
    fs.writeFileSync(path.join(itemDir, `${doc}.md`), `---\ntitle: Accounts\nstatus: ${doc === 'spec' ? 'signed off' : 'accepted'}\n---\n\n# Accounts\n\n${body}\n`);
  }
  assert.notEqual(gitOut(folder, ['add', '-A']), null);
  assert.notEqual(gitOut(folder, ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.com', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'Sign the documents']), null);
  const active = new Map();
  const starts = [];
  const ctx = {
    ws, active, events: new EventEmitter(), runSlots: () => ({ max: 4 }),
    startWorkflowRun: async ({ file, inputs, mock, projectId, onFinished }) => {
      starts.push(inputs);
      const run = new WorkflowRun({ file, inputs, mock, runsDir: ws.runs, skillsDirs: [ws.skills], projectId, mockSequences: { answers: { plan_to_issues: [answer()] } } });
      active.set(run.runId, run);
      run.on('event', (event) => { if (event.type === 'workflow.finished') { active.delete(run.runId); onFinished(event); } });
      void run.start();
      return { runId: run.runId };
    },
  };
  const channels = docs(ctx);
  const call = (name) => channels.find((entry) => entry.channel === name).fn({ projectId: PROJECT, item: ITEM });
  const file = async () => {
    call('docs:refine-plan-issues');
    for (let remaining = 400; remaining > 0; remaining -= 1) {
      const state = call('docs:plan-issue-progress');
      if (['done', 'fallback', 'conflict', 'error'].includes(state?.state)) return state;
      await delay(15);
    }
    return assert.fail(`Issue creation did not settle: ${JSON.stringify(call('docs:plan-issue-progress'))}`);
  };
  return { file, folder, starts, local: () => readLocalIssues(ws.backlog, PROJECT) || [] };
}

test('#938 each screen issue links the mockups its requirements cite, also the ones the model left out', async (t) => {
  const service = setup(t, { images: ['Normal-contas-desktop.png', 'Exclusiva-menu.png'] });
  const state = await service.file();
  assert.equal(state.state, 'done', state.error);
  const commit = gitOut(service.folder, ['rev-parse', 'HEAD']);
  const linked = (name) => [{ file: name, ref: `${FOLDER}/images/${name}?at=${commit}` }];
  const mockups = Object.fromEntries(service.local().filter((entry) => entry.title.startsWith('Deliver '))
    .map((entry) => [entry.title.replace('Deliver ', ''), issueMockups(entry.body)]));
  assert.deepEqual(mockups, {
    data: [],
    list: linked('Normal-contas-desktop.png'),
    details: linked('Normal-contas-desktop.png'),
    menu: linked('Exclusiva-menu.png'),
  });
});

test('#938 a cited mockup that is missing stops before the model turn and names the requirement and the file', async (t) => {
  const service = setup(t, { images: ['Normal-contas-desktop.png'] });
  const state = await service.file();
  assert.equal(state.state, 'error');
  assert.match(state.error, /R31[\s\S]*Exclusiva-menu\.png/);
  assert.equal(service.starts.length, 0);
  assert.deepEqual(service.local(), []);
});
