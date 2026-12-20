// An isolated, offline pilot. The production workflow catalog is not involved.
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const yaml = require('js-yaml');
const { execFileSync } = require('node:child_process');
const { upgrade } = require('../poc/super-agent/upgrade.cjs');
const { context, verifyPaths } = require('../poc/super-agent/prepare.cjs');
const { render } = require('../packages/engine/engine/run/templates');
const { WorkflowRun } = require('../packages/engine/engine/workflow');
require('../packages/engine/domains/run').useRunComposition();

function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-history-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const endings = ['retrospective', 'ci_failed', 'retrospective_stopped'];
function fixture() {
  return {
    apiVersion: 'craftorio/v1', kind: 'Workflow', metadata: { name: 'delivery-test' },
    inputs: {}, orchestrator: { supervisor: { enabled: false, on_call: false } },
    agents: { super_agent: { provider: 'claude', model: 'mock-model', session: 'ephemeral' } },
    steps: [
      {
        id: 'develop', agent: 'super_agent',
        prompt: 'Develop {% if vars.last_note %}{{ vars.last_note }}{% endif %}',
        output_schema: { type: 'object', properties: {
          done: { type: 'boolean' }, handoff_note: { type: 'string' }, summary: { type: 'string' },
        } },
        transitions: [
          { when: 'output.done == false', goto: 'develop', set: { sessions: '1', notes: 'old', last_note: 'old' } },
          { when: 'true', goto: 'ci' },
        ],
      },
      { id: 'ci', agent: 'super_agent', prompt: 'Check',
        transitions: [{ when: 'true', goto: 'retrospective' }] },
      ...endings.map(id => ({ id, agent: 'super_agent',
        prompt: '## Your handoff notes of this run\n{{ vars.notes or "(no handoff: one session)" }}\nExplain the result.',
        transitions: [{ when: 'true', goto: 'end' }],
      })),
    ],
  };
}

test('the pilot passes the final note and the earlier theme through real ephemeral mock sessions', async t => {
  const runsDir = temp(t);
  const file = path.join(runsDir, 'pilot.yaml');
  const wf = upgrade(fixture());
  assert.deepEqual(wf.steps[0].transitions[0].set, { sessions: '1' });
  fs.writeFileSync(file, yaml.dump(wf));
  const run = new WorkflowRun({ file, inputs: {}, mock: true, runsDir,
    mockSequences: { answers: { develop: [
      { done: false, handoff_note: 'fixture partial' }, { done: true, handoff_note: 'fixture complete' },
    ] } },
  });
  const events = [];
  run.on('event', event => events.push(event));
  await run.start();
  const end = events.find(e => e.type === 'workflow.finished');
  assert.equal(end.status, 'success', end.error);
  const prompts = id => events.filter(e => e.type === 'session.message_sent' && e.step_id === id).map(e => e.prompt);
  assert.match(prompts('develop')[1], /fixture partial/);
  assert.match(prompts('retrospective')[0], /fixture partial.*fixture complete/s);
});

test('completed visits after local and CI retries survive all retrospective exits', () => {
  const source = fixture();
  const wf = upgrade(source);
  const outputs = [{ done: true, handoff_note: 'initial result' }, { done: true, summary: 'local retry' },
    { done: true, handoff_note: 'remote correction' }];
  const steps = { develop: { visits: 3, outputs, output: outputs[2] } };
  for (const step of wf.steps.filter(s => endings.includes(s.id))) {
    const text = render(step.prompt, { steps, vars: {} });
    assert.match(text, /initial result.*Partial .*local retry.*remote correction/s);
    assert.doesNotMatch(text, /no handoff: one session/);
  }
  assert.match(source.steps[0].prompt, /vars.last_note/);
});

test('generated context distinguishes a new file from a missing contract and finds shared routes', t => {
  const repo = temp(t);
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  git('init', '-q');
  for (const [file, text] of Object.entries({
    'fragments/shared.yaml': 'steps: []',
    'src/helper.js': 'module.exports = {}',
    'src/main.js': "require('./helper')",
    'workflows/fix.yaml': '    fragment: shared',
    'test/route.test.js': "const scenario = 'fix.yaml ci_status mock'",
  })) {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), text);
  }
  git('add', '.');
  git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgSign=false', 'commit', '-qm', 'fixture');
  const base = git('rev-parse', 'HEAD');
  git('update-ref', 'refs/remotes/origin/main', base);
  const args = { repo, base, files: ['fragments/shared.yaml', 'src/helper.js'], checklist: '## Before editing\nRead.' };
  const result = context(args);
  for (const file of ['src/main.js', 'workflows/fix.yaml', 'test/route.test.js']) assert.ok(result.includes(file), file);
  const missing = 'Read contract `src/absent.js`.';
  assert.throws(() => verifyPaths(repo, '', missing), /generated contract/);
  assert.deepEqual(verifyPaths(repo, missing, missing), ['src/absent.js']);
  assert.deepEqual(verifyPaths(repo, '', 'Contract: create `src/new.js`.'), []);
  fs.writeFileSync(path.join(repo, 'src/helper.js'), 'edited');
  assert.throws(() => context(args), /clean/);
});
