// #427: PRs and commits opened by Craftorio say so. Acceptance tests written before the code.
// Spec (issue #427, owner's decision 2026-12-07):
// - Claude Code sessions a run launches get Claude Code's `attribution` setting (the --settings JSON's
//   `attribution: { commit, pr }`): the PR text names Craftorio, the run's id and Claude Code ("🤖 Opened by
//   Craftorio (run <id>) · built with Claude Code"), the commit trailer names Craftorio.
// - The step that opens / updates the PR/MR (fragments/pr-pipeline.yaml: `ci` and `pr_open`) writes a Craftorio
//   footer in the body, whatever the agent: the run (its id), the issue it closes, the workflow and the run's cost.
// - A project turns the footer off (or adjusts it) in .craftorio/project.yaml.
// Seams: WorkflowRun whose Claude "CLI" is test/fixtures/fake-claude-instructions.js (records argv and the
// --settings JSON, no model call); the `ci` / `pr_open` prompts of workflows/feature.yaml rendered with the scope
// of a constructed (never started) simulated WorkflowRun (`run.ctx`); parseManifest of project-manifest.js.
// Assumptions (nobody to ask):
// - the footer is asked for in the prompt of the step that opens the PR/MR (the agent writes the body), so the
//   rendered prompt carries the run id, the workflow's name and the word "cost"; the values come from the run's
//   own template scope (run.ctx, plus whatever the engine adds to it before the turn).
// - the manifest key is `pr_footer`: parseManifest returns `pr_footer: { enabled, ... }`, enabled by default,
//   `pr_footer: false` or `pr_footer: { enabled: false }` turns it off, a `text` string is kept (the adjustment).
require('../../domains/run').useRunComposition(); // #499: these tests start runs, so they hand the run its composition
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { WorkflowRun, render } = require('../../engine/workflow');
const { fixture, git } = require('../worktree-helpers');

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const FAKE = path.join(__dirname, '..', 'fixtures', 'fake-claude-instructions.js').replace(/\\/g, '/');

function tmpDir(t, prefix) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return dir;
}

// ---- the Claude Code session's attribution setting -----------------------------------------------

// One run of a Claude agent (the fake CLI) on a fresh repository → the CLI's recorded calls and the run's id
async function claudeRun(t, { agent = '' } = {}) {
  const f = fixture(t);
  // the "CLI" is node + a fake that calls no model: the simulation-only guard is lifted for the test
  for (const k of ['CRAFTORIO_SIMULATION_ONLY', 'CRAFTORIO_WORKSPACE', 'CRAFTORIO_USER_DATA']) {
    const v = process.env[k];
    delete process.env[k];
    t.after(() => { if (v !== undefined) process.env[k] = v; });
  }
  const record = path.join(f.tmp, 'calls.jsonl');
  const file = path.join(f.tmp, 'wf.yaml');
  fs.writeFileSync(file, [
    'metadata: { name: attribution-427 }',
    'providers:',
    `  claude: { type: claude-code, command: node, args: ["${FAKE}", "--record", "${record.replace(/\\/g, '/')}", "-p"], resume_args: ["--resume", "{{ session_id }}"] }`,
    'inputs:',
    '  repo_path: { type: string, required: true }',
    'orchestrator:',
    '  worktree: { repo: "{{ inputs.repo_path }}", base: main }',
    'agents:',
    `  dev: { provider: claude, model: fake, session: ephemeral, working_dir: "{{ worktree_dir }}", capabilities: { tools: [read] }${agent} }`,
    'steps:',
    '  - { id: work1, agent: dev, supervise: false, prompt: "Do it." }',
  ].join('\n'));
  const run = new WorkflowRun({ file, inputs: { repo_path: f.repo }, runsDir: path.join(f.tmp, 'runs'), worktreesDir: f.worktrees, skillsDirs: [path.join(ROOT, 'skills')] });
  const events = [];
  run.on('event', (ev) => events.push(ev));
  await run.start();
  const finished = events.find((e) => e.type === 'workflow.finished');
  assert.equal(finished.status, 'success', finished.error);
  const calls = fs.readFileSync(record, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  return { calls, runId: run.runId };
}

// the attribution texts a call received, as strings ('' when absent): a failure's message stays short
const attributionOf = (call) => {
  const a = call.settings && typeof call.settings === 'object' ? call.settings.attribution : null;
  return { pr: typeof a?.pr === 'string' ? a.pr : '', commit: typeof a?.commit === 'string' ? a.commit : '' };
};

test('#427 a Claude Code session of a run gets an attribution for PRs naming Craftorio, the run and Claude Code', { timeout: 60000 }, async (t) => {
  const { calls, runId } = await claudeRun(t);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].argv.filter((a) => a === '--settings').length, 1, 'one --settings per call (#43)');
  const { pr } = attributionOf(calls[0]);
  assert.match(pr, /Craftorio/, `attribution.pr: "${pr}"`);
  assert.equal(pr.includes(runId), true, `attribution.pr names the run ${runId}: "${pr}"`);
  assert.match(pr, /Claude Code/, `attribution.pr: "${pr}"`);
});

test('#427 a Claude Code session of a run gets a commit trailer naming Craftorio', { timeout: 60000 }, async (t) => {
  const { calls } = await claudeRun(t);
  const { commit } = attributionOf(calls[0]);
  assert.match(commit, /Craftorio/, `attribution.commit: "${commit}"`);
});

test('#427 an agent with isolation: false gets the attribution too (its own settings files still load)', { timeout: 60000 }, async (t) => {
  const { calls, runId } = await claudeRun(t, { agent: ', isolation: false' });
  const { pr, commit } = attributionOf(calls[0]);
  assert.equal(pr.includes('Craftorio') && pr.includes(runId), true, `attribution.pr: "${pr}"`);
  assert.match(commit, /Craftorio/, `attribution.commit: "${commit}"`);
});

test('#427 a workflow whose own arguments hold --settings keeps it as the only one, with no attribution added (#43)', { timeout: 60000 }, async (t) => {
  const { calls } = await claudeRun(t, { agent: ', isolation: false, cli_args: ["--settings", "{}"]' });
  assert.equal(calls[0].argv.filter((a) => a === '--settings').length, 1);
  assert.deepEqual(calls[0].settings, {});
});

test('#427 a simulated run gives its sessions no attribution', (t) => {
  const run = new WorkflowRun({
    file: path.join(ROOT, 'workflows', 'feature.yaml'), mock: true, runsDir: tmpDir(t, 'attribution-427-sim-'),
    inputs: { task: 'Add a dark theme toggle', repo_path: '/repos/demo' },
  });
  assert.equal(run.sessionAttribution({ providerType: 'claude-code', ownArgs: [] }), null);
});

test('#427 Codex and Grok sessions get no attribution argument (their CLIs have no such setting); Claude Code does', () => {
  const caps = require('../../engine/capabilities');
  const attribution = { pr: '🤖 Opened by Craftorio (run r-427) · built with Claude Code', commit: 'Generated-by: Craftorio (run r-427) with Claude Code' };
  for (const type of ['codex-cli', 'grok-cli']) {
    const { args } = caps.providerArgs(type, { caps: null, attribution });
    assert.equal(args.join(' ').includes('Craftorio'), false, `${type}: ${args.join(' ')}`);
    assert.deepEqual(args, caps.providerArgs(type, { caps: null }).args, `${type}: same arguments with or without it`);
  }
  const { args } = caps.providerArgs('claude-code', { caps: null, attribution });
  assert.deepEqual(JSON.parse(args[args.indexOf('--settings') + 1]).attribution, { commit: attribution.commit, pr: attribution.pr });
});

// ---- the Craftorio footer in the PR/MR body ------------------------------------------------------

const ISSUE = 'https://github.com/acme/demo/issues/12';
// the prompt of `stepId` in workflows/feature.yaml, rendered with a simulated run's own scope (never started),
// for a Remote run implementing ISSUE → { prompt, runId }
function prPrompt(t, stepId, inputs = {}) {
  const runsDir = tmpDir(t, 'attribution-427-runs-');
  const run = new WorkflowRun({
    file: path.join(ROOT, 'workflows', 'feature.yaml'), mock: true, runsDir,
    inputs: { task: 'Add a dark theme toggle', repo_path: '/repos/demo', issue: ISSUE, mode: 'remote', base_branch: 'main', ...inputs },
  });
  const step = run.wf.steps.find((s) => s.id === stepId);
  assert.ok(step, `step "${stepId}" in workflows/feature.yaml`);
  const prompt = render(String(step.prompt), { ...run.ctx, run_branch: 'feat/dark-theme', vars: { ...(run.ctx.vars || {}) } });
  return { prompt, runId: run.runId };
}

for (const [stepId, ci] of [['ci', 'pr+release'], ['pr_open', 'none']]) {
  test(`#427 ${stepId}: the PR/MR body gets a Craftorio footer naming the run`, (t) => {
    const { prompt, runId } = prPrompt(t, stepId, { ci });
    assert.match(prompt, /Craftorio/, 'the prompt asks for a Craftorio footer');
    assert.equal(prompt.includes(runId), true, `the footer names the run ${runId}`);
  });

  // #612: the run's cost and the workflow's name are no longer told in the body (the cost only when the
  // project turns it on, test/run/pr-body-612.test.js); the issue it closes still is
  test(`#427 ${stepId}: the PR/MR body closes the issue it implements`, (t) => {
    const { prompt } = prPrompt(t, stepId, { ci });
    assert.equal(prompt.includes(ISSUE) || prompt.includes('#12'), true, 'the prompt names the issue');
    assert.doesNotMatch(prompt, /cost so far/i, 'no cost in the body by default (#612)');
  });
}

// ---- the project's choice: .craftorio/project.yaml -----------------------------------------------

const manifest = () => require('../../domains/project/project-manifest');

test('#427 project.yaml: the PR footer is on by default', () => {
  const { parseManifest } = manifest();
  assert.equal(parseManifest('version: 1\n').pr_footer?.enabled, true);
  assert.equal(parseManifest('').pr_footer?.enabled, true);
});

test('#427 project.yaml: `pr_footer: false` and `pr_footer: { enabled: false }` turn the footer off', () => {
  const { parseManifest } = manifest();
  assert.equal(parseManifest('pr_footer: false\n').pr_footer?.enabled, false);
  assert.equal(parseManifest('pr_footer:\n  enabled: false\n').pr_footer?.enabled, false);
});

test('#427 project.yaml: a footer text adjusts it and keeps the footer on; a wrong value never breaks the manifest', () => {
  const { parseManifest } = manifest();
  const adjusted = parseManifest('pr_footer:\n  text: "Built at Acme with Craftorio"\n');
  assert.equal(adjusted.pr_footer?.enabled, true);
  assert.equal(adjusted.pr_footer?.text, 'Built at Acme with Craftorio');
  const wrong = parseManifest('pr_footer: 42\n');
  assert.equal(wrong.pr_footer?.enabled, true);
  assert.deepEqual(wrong.errors, []);
});
