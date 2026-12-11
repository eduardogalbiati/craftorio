// #162 internals of domains/po/po-labels.js: the estimates read from the roadmap items (only the issues each item
// plans, none left out), and a platform issue labelled with the injected exec (never a real CLI): the label created
// first when the repository lacks it, read once per call; skipped when it already has a complexity label or no exec.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const poLabels = require('../../domains/po/po-labels');

const tmp = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'po-labels-162-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

test('#162 estimatesOfStages: one estimate per issue (the first wins), invalid entries ignored', () => {
  const stages = [{ items: [{ issues: [3], estimated: [{ issue: 3, complexity: 1 }, { issue: 'x', complexity: 2 }] }, { issues: [3, 5], estimated: [{ issue: 3, complexity: 4 }, { issue: 5, complexity: 0 }] }] }, { items: [{}] }];
  assert.deepEqual(poLabels.estimatesOfStages(stages), [{ issue: 3, complexity: 1 }]);
});

test('#162 estimatesOfStages: an issue the item does not plan, or one left out, has no estimate', () => {
  const stages = [{ items: [{ issues: [{ number: 1 }, 2], estimated: [{ issue: 1, complexity: 1 }, { issue: 2, complexity: 2 }, { issue: 9, complexity: 3 }] }] }];
  assert.deepEqual(poLabels.estimatesOfStages(stages, { leftOut: [2] }), [{ issue: 1, complexity: 1 }]);
});

test('#162 labelEstimates: a platform issue gets complexity:n through exec, its label created first; a labelled one and a run without exec are skipped', async (t) => {
  const dir = tmp(t);
  const calls = [];
  const exec = async (cli, args) => { calls.push([cli, ...args]); return args[0] === 'label' && args[1] === 'list' ? '[{"name":"bug"}]' : ''; };
  const issues = [{ number: 7, labels: [] }, { number: 6, labels: [] }, { number: 8, labels: [{ name: 'complexity:2' }] }];
  const stages = [{ items: [{ issues: [7, 6, 8], estimated: [{ issue: 7, complexity: 1 }, { issue: 6, complexity: 1 }, { issue: 8, complexity: 1 }] }] }];
  const repo = 'https://github.com/o/r';
  const done = await poLabels.labelEstimates({ dir, projectId: 'p', stages, issues, platform: 'github', repo, exec });
  const none = await poLabels.labelEstimates({ dir, projectId: 'p', stages, issues, platform: 'github', repo, exec: null });
  // #612: the label is added through the REST API (POST repos/<repo>/issues/<n>/labels), not gh issue edit
  const kinds = calls.map((c) => (c[1] === 'api' ? `api ${c.find((a) => /^repos\//.test(a))}` : `${c[1]} ${c[2]}`));
  assert.deepEqual([done, kinds, none], [[7, 6], ['label list', 'label create', 'api repos/o/r/issues/7/labels', 'api repos/o/r/issues/6/labels'], []]);
});

test('#162 labelEstimates on GitLab: the issue is updated with complexity:n, no label listed or created first', async (t) => {
  const dir = tmp(t);
  const calls = [];
  const exec = async (cli, args) => { calls.push([cli, ...args]); return ''; };
  const stages = [{ items: [{ issues: [4], estimated: [{ issue: 4, complexity: 1 }] }] }];
  const done = await poLabels.labelEstimates({ dir, projectId: 'p', stages, issues: [{ number: 4, labels: [] }], platform: 'gitlab', repo: 'https://gitlab.com/o/r', exec });
  assert.deepEqual(
    [done, calls.length, calls.some((c) => c[1] === 'label'), calls.every((c) => c.join(' ').includes('complexity:1'))],
    [[4], 1, false, true],
    JSON.stringify(calls),
  );
});

test('#162 ensureLabel: a label the repository already has (other case) is not created again; a missing one is', async () => {
  const { ensureLabel } = require('../../domains/backlog/issues');
  const calls = [];
  const exec = async (cli, args) => { calls.push([cli, ...args]); return args[0] === 'label' && args[1] === 'list' ? '[{"name":"Complexity:1"}]' : ''; };
  const repo = 'https://github.com/o/r';
  await ensureLabel({ platform: 'github', repo, label: { name: 'complexity:1' }, exec });
  const afterExisting = calls.map((c) => `${c[1]} ${c[2]}`);
  calls.length = 0;
  const names = await ensureLabel({ platform: 'github', repo, label: { name: 'complexity:2' }, exec });
  const afterMissing = calls.map((c) => `${c[1]} ${c[2]}`);
  assert.deepEqual([afterExisting, afterMissing, names], [['label list'], ['label list', 'label create'], ['Complexity:1', 'complexity:2']]);
});

test('#162 ensureLabel with the names already read (known) lists nothing; GitLab answers null without a call', async () => {
  const { ensureLabel } = require('../../domains/backlog/issues');
  const calls = [];
  const exec = async (cli, args) => { calls.push([cli, ...args]); return ''; };
  const known = await ensureLabel({ platform: 'github', repo: 'https://github.com/o/r', label: { name: 'complexity:3' }, exec, known: ['complexity:3'] });
  const gitlab = await ensureLabel({ platform: 'gitlab', repo: 'https://gitlab.com/o/r', label: { name: 'complexity:3' }, exec });
  assert.deepEqual([known, gitlab, calls.length], [['complexity:3'], null, 0]);
});
