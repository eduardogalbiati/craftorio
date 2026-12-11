// #597 internals of the project panel's grades (domains/project/project-grades.js): the safe suggestion, the order of
// equal grades, a stalled pull request's number, and the words of a box not known yet.
const test = require('node:test');
const assert = require('node:assert/strict');
const { gradeProject } = require('../../domains/project');

const NOW = new Date('2026-12-11T12:00:00Z');
const RUN = '2026-12-10T09:00:00.000Z';
const DAY = 24 * 60 * 60 * 1000;
const store = (findings) => ({ version: 1, lastRun: RUN, tools: {}, findings: Object.fromEntries(findings.map((f, i) => [`f${i}`, { id: `f${i}`, tools: [], ids: [], ...f }])) });
const pulls = (hours) => hours.map((h, i) => {
  const closed = NOW.getTime() - (1 + i) * DAY;
  return { number: i + 1, author: 'x', createdAt: new Date(closed - h * 3600000).toISOString(), closedAt: new Date(closed).toISOString() };
});

test('#597 the safe suggestion prefers adding tests over a box already suggested', () => {
  const r = gradeProject({
    security: store([{ kind: 'secret', severity: 'high', file: 'a.js' }, { kind: 'secret', severity: 'high', file: 'b.js' }]),
    quality: { asOf: RUN, files: 100, problemFiles: Array.from({ length: 20 }, (_, i) => ({ path: `m${i}.js` })) },
    tests: { asOf: RUN, testFiles: 3, parts: [{ path: 'p', tests: 'few' }] },
    probe: null,
    activity: null,
  }, { now: NOW });
  assert.deepEqual(r.suggestions.map((s) => [s.kind, s.box]), [['start', 'security'], ['important', 'quality'], ['safe', 'tests']]);
  assert.match(r.suggestions[0].title, /a\.js.*b\.js/);
});

test('#597 equal grades keep the fixed order; a box not known yet has no word of a letter', () => {
  const r = gradeProject({ security: store([]), quality: { asOf: RUN, files: 100, problemFiles: [] }, tests: null, probe: null, activity: null }, { now: NOW });
  assert.deepEqual(r.boxes.map((b) => b.key), ['security', 'quality', 'tests', 'activity']);
  assert.equal(r.boxes[3].word, 'Not known yet');
  assert.deepEqual(r.suggestions, []);
});

test('#597 a medium flaw with no fix ready is still C; a stalled pull request is named by its number', () => {
  const sec = gradeProject({ security: store([{ kind: 'dependency', severity: 'medium', package: 'qs', fixedIn: null }]) }, { now: NOW }).boxes[0];
  assert.equal(sec.grade, 'C');
  const list = pulls([10, 12, 20, 8, 16]);
  list.push({ number: 42, author: 'x', createdAt: new Date(NOW.getTime() - 3 * DAY).toISOString(), closedAt: null });
  const act = gradeProject({ activity: { asOf: RUN, pulls: list } }, { now: NOW }).boxes.find((b) => b.key === 'activity');
  assert.equal(act.grade, 'B');
  assert.match(act.raise, /#42/);
});
