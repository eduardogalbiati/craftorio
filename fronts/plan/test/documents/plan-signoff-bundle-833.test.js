// #833 the plan's issues on the Roadmap follow their size: placeOnRoadmap (packages/engine/fronts/plan/domains/
// plan-signoff.js, docs:place-issues) with execution 'each' puts the small issues next to each other (complexity 1–2,
// the `complexity` "Create issues" kept with each one) in one item while their sum stays ≤ 6, the Product Owner's
// rule; a larger or unsized issue runs alone; 'together' keeps one item for all. The roadmap's refs carry no
// `complexity` (the run reads the issue's label).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const roadmaps = require('@craftorio/engine/domains/roadmap/roadmap');
const { itemIssues } = require('@craftorio/engine/domains/backlog/issues');
const { placeOnRoadmap, refOf } = require('@craftorio/engine/fronts/plan/domains/plan-signoff');

const PROJECT = 'proj';
const issue = (number, complexity) => ({ number, title: `Step ${number}`, url: `https://github.com/o/r/issues/${number}`, ...(complexity ? { complexity } : {}) });

function placed(t, issues, execution) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'signoff833-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  placeOnRoadmap({ roadmapDir: dir, projectId: PROJECT, issues, stage: 'new', workflow: 'feature.yaml', execution });
  return roadmaps.readRoadmap(dir, PROJECT).stages[0].items.map((x) => itemIssues(x));
}

test('#833 "each": small issues next to each other share one item while their complexity sums to 6 at most', (t) => {
  const items = placed(t, [issue(10, 2), issue(11, 1), issue(12, 2), issue(13, 2), issue(14, 4), issue(15, 1), issue(16)], 'each');
  assert.deepEqual(items.map((x) => x.map((i) => Number(i.number))), [[10, 11, 12], [13], [14], [15], [16]]);
});

test('#833 "together" keeps one item for every issue, whatever their size; the refs carry no complexity', (t) => {
  const items = placed(t, [issue(10, 1), issue(11, 5)], 'together');
  assert.deepEqual([items.map((x) => x.map((i) => Number(i.number))), items[0].some((i) => 'complexity' in i)], [[[10, 11]], false]);
});

test('#833 refOf keeps the complexity "Create issues" filed (the record), and no other new field', () => {
  assert.deepEqual([refOf(issue(10, 3)), refOf({ ...issue(11), local: true })], [
    { number: 10, title: 'Step 10', url: 'https://github.com/o/r/issues/10', complexity: 3 },
    { number: 11, title: 'Step 11', url: 'https://github.com/o/r/issues/11', local: true },
  ]);
});
