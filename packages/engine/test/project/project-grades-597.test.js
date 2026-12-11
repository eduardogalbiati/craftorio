// @ts-nocheck
// #597 acceptance tests (written before the code): the project panel's grades, A to E, for security, quality,
// tests and activity, each with its word, the fact that weighs most and what would raise it; "not known yet" with
// what is missing; the tests' grade partial until a probe ran; three suggestions from the same facts, no model; and
// the reader that only reads what the analyses already keep, saying from when.
// Rules: intents/2026-12-10-project-import/assets/notas-das-caixas.md (craftorio-docs).
//
// The seams (the project module's public entry, packages/engine/domains/project/index.js):
// - gradeProject(facts, { now }) → { boxes, suggestions }, synchronous and pure. facts:
//   { security: <the security store, as findings.json keeps it> | null,
//     quality: { asOf, files, problemFiles: [{ path, reason }] } | null,
//     tests: { asOf, testFiles, parts: [{ path, tests: 'covered' | 'few' | 'none' }] } | null,
//     probe: { asOf, failingTests, unnoticedBreak } | null,
//     activity: { asOf, pulls: [{ number, author, createdAt, closedAt }] } | null }
//   Each box: { key, grade ('A'..'E' or null), word, known, partial, reason, raise, missing, asOf }.
//   Each suggestion: { kind ('start' | 'important' | 'safe'), box, title, reason }.
// - readProjectGrades(workspaceRoot, projectId, { now }) → the same, from the workspace's stored analyses.
// Each module is loaded inside the tests, so the file loads before the code exists.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const project = () => require('../../domains/project');
const grade = (facts) => {
  const { gradeProject } = project();
  assert.equal(typeof gradeProject, 'function', 'domains/project exports gradeProject');
  return gradeProject(facts, { now: NOW });
};
const box = (result, key) => {
  const found = result.boxes.find((b) => b.key === key);
  assert.ok(found, `a ${key} box`);
  return found;
};

const NOW = new Date('2026-12-11T12:00:00Z');
const DAY = 24 * 60 * 60 * 1000;
const ago = (days) => new Date(NOW.getTime() - days * DAY).toISOString();
const RUN = '2026-12-10T09:00:00.000Z';

// --- facts -------------------------------------------------------------------------------------------------------

/** A security store as domains/security keeps it in <workspace>/security/<project>/findings.json. */
function securityStore(list, lastRun = RUN) {
  const findings = {};
  list.forEach((f, i) => {
    const id = f.id || `f${i}`;
    findings[id] = { id, tools: [], firstSeen: ago(20), lastSeen: RUN, ids: [], fixedIn: null, ...f };
  });
  return { version: 1, lastRun, tools: {}, findings };
}
const secret = (file = 'src/config.js') => ({ kind: 'secret', severity: 'high', rule: 'aws-access-key', file, line: 3 });
const dependency = (pkg, severity, fixedIn = null) => ({ kind: 'dependency', severity, package: pkg, version: '1.0.0', fixedIn, ids: ['CVE-2026-0001'] });

const quality = (problems, files = 200) => ({
  asOf: RUN,
  files,
  problemFiles: Array.from({ length: problems }, (_, i) => ({ path: `src/m${i}.js`, reason: ['duplication', 'huge', 'tangled'][i % 3] })),
});

const tests = (parts, testFiles = 40) => ({
  asOf: RUN,
  testFiles,
  parts: parts.map((coverage, i) => ({ path: `src/part${i}`, tests: coverage })),
});

/** Pull requests closed over the last days (within the 30-day window), each open for `hours` (one per pull request). */
function pulls(hours, authors = ['ana', 'bruno', 'carla']) {
  return hours.map((h, i) => {
    const closed = NOW.getTime() - (1 + i) * DAY;
    const created = closed - h * 60 * 60 * 1000;
    return { number: i + 1, author: authors[i % authors.length], createdAt: new Date(created).toISOString(), closedAt: new Date(closed).toISOString() };
  });
}
const activity = (list) => ({ asOf: RUN, pulls: list });

// The four projects the task names (the import's test repositories, as their stored analyses read them).
const CASES = {
  healthy: {
    security: securityStore([]),
    quality: quality(1, 400),
    tests: tests(['covered', 'covered', 'covered']),
    probe: null,
    activity: activity(pulls([6, 10, 12, 20, 8, 14])),
  },
  bleeding: {
    security: securityStore([secret(), dependency('lodash', 'critical', '4.17.21'), dependency('minimist', 'medium', '1.2.8')]),
    quality: quality(20, 200),
    tests: tests(['none', 'none', 'none', 'covered']),
    probe: null,
    activity: activity(pulls([200, 240, 300, 260, 280, 220])),
  },
  'no-tests': {
    security: securityStore([]),
    quality: quality(0, 50),
    tests: tests([], 0),
    probe: null,
    activity: activity(pulls([6, 10, 12, 20, 8])),
  },
  alone: {
    security: securityStore([]),
    quality: quality(0, 30),
    tests: tests(['covered']),
    probe: null,
    activity: activity([]),
  },
};
const facts = (name, over = {}) => ({ ...CASES[name], ...over });

// --- the four projects --------------------------------------------------------------------------------------------

test('#597 a healthy project gets A in every box, with the tests grade partial before a probe', () => {
  const result = grade(facts('healthy'));
  for (const key of ['security', 'quality', 'tests', 'activity']) {
    const b = box(result, key);
    assert.equal(b.known, true, `${key} is known`);
    assert.equal(b.grade, 'A', `${key} grade`);
  }
  assert.equal(box(result, 'tests').partial, true);
});

test('#597 a bleeding project: the worst box comes first, graded E', () => {
  const result = grade(facts('bleeding'));
  assert.equal(box(result, 'security').grade, 'E');
  assert.equal(box(result, 'quality').grade, 'D');
  assert.equal(box(result, 'tests').grade, 'D');
  assert.equal(box(result, 'activity').grade, 'D');
  assert.equal(result.boxes[0].key, 'security');
  const order = 'ABCDE';
  const grades = result.boxes.map((b) => order.indexOf(b.grade));
  assert.deepEqual(grades, [...grades].sort((a, b) => b - a), 'from the worst box to the best');
});

test('#597 a project with no tests at all gets E in tests: a fact, not missing data', () => {
  const b = box(grade(facts('no-tests')), 'tests');
  assert.equal(b.known, true);
  assert.equal(b.grade, 'E');
  assert.equal(typeof b.reason, 'string');
  assert.ok(b.reason.length > 0);
});

test('#597 a person alone with no pull requests: activity is "not known yet", says what is missing, and goes last', () => {
  const result = grade(facts('alone'));
  const b = box(result, 'activity');
  assert.equal(b.known, false);
  assert.equal(b.grade, null);
  assert.match(String(b.missing), /pull request/i);
  assert.equal(result.boxes[result.boxes.length - 1].key, 'activity');
});

// --- each box: its letter, its word, its reason, what would raise it -----------------------------------------------

test('#597 every known grade has its word (one per letter), a one-sentence reason and, below A, what would raise it', () => {
  const words = new Map();
  for (const name of Object.keys(CASES)) {
    for (const b of grade(facts(name)).boxes.filter((x) => x.known)) {
      assert.match(b.grade, /^[A-E]$/);
      assert.equal(typeof b.word, 'string');
      assert.ok(b.word.length > 0, `${name}/${b.key} has a word`);
      if (words.has(b.grade)) assert.equal(b.word, words.get(b.grade), `the same word for ${b.grade}`);
      words.set(b.grade, b.word);
      assert.equal(typeof b.reason, 'string');
      assert.ok(b.reason.length > 0 && !b.reason.includes('\n'), `${name}/${b.key} reason in one line`);
      if (b.grade !== 'A') assert.ok(typeof b.raise === 'string' && b.raise.length > 0, `${name}/${b.key} says what would raise it`);
    }
  }
  assert.equal(new Set(words.values()).size, words.size, 'each letter has its own word');
});

// --- security: the worst thing open, not the count -----------------------------------------------------------------

test('#597 security: nothing open is A; fixed and accepted findings do not count', () => {
  const store = securityStore([
    { ...secret(), fixedAt: ago(3) },
    { ...dependency('lodash', 'critical', '4.17.21'), accepted: { reason: 'not reachable', until: '2027-06-01T00:00:00Z' } },
  ]);
  assert.equal(box(grade(facts('healthy', { security: store })), 'security').grade, 'A');
});

test('#597 security: many light points stay B (the worst thing decides, not the count)', () => {
  const store = securityStore(Array.from({ length: 10 }, (_, i) => dependency(`pkg${i}`, 'low')));
  assert.equal(box(grade(facts('healthy', { security: store })), 'security').grade, 'B');
});

test('#597 security: a known flaw with its fix ready is C, and the reason names it', () => {
  const store = securityStore([dependency('minimist', 'medium', '1.2.8')]);
  const b = box(grade(facts('healthy', { security: store })), 'security');
  assert.equal(b.grade, 'C');
  assert.match(b.reason, /minimist/);
});

test('#597 security: one serious thing (a secret in the code, a critical flaw) is D; two or more are E', () => {
  const g = (list) => box(grade(facts('healthy', { security: securityStore(list) })), 'security').grade;
  assert.equal(g([secret()]), 'D');
  assert.equal(g([dependency('lodash', 'critical', '4.17.21')]), 'D');
  assert.equal(g([secret(), dependency('lodash', 'critical', '4.17.21')]), 'E');
  assert.equal(g([secret('a.js'), secret('b.js')]), 'E');
});

// --- quality: by proportion ----------------------------------------------------------------------------------------

test('#597 quality: problem files per hundred decide (under 1 A, up to 3 B, 6 C, 12 D, more E)', () => {
  const g = (problems, files) => box(grade(facts('healthy', { quality: quality(problems, files) })), 'quality').grade;
  assert.equal(g(0, 200), 'A');
  assert.equal(g(5, 200), 'B');
  assert.equal(g(10, 200), 'C');
  assert.equal(g(20, 200), 'D');
  assert.equal(g(40, 200), 'E');
});

test('#597 quality: a big repository is not graded worse for its size', () => {
  const g = (problems, files) => box(grade(facts('healthy', { quality: quality(problems, files) })), 'quality').grade;
  assert.equal(g(5, 2000), 'A');
});

// --- tests: the sensitive parts that have tests; partial until a probe -----------------------------------------------

test('#597 tests: all parts covered A, one with few B, one almost without C, most without D', () => {
  const g = (parts) => box(grade(facts('healthy', { tests: tests(parts) })), 'tests').grade;
  assert.equal(g(['covered', 'covered', 'covered', 'covered']), 'A');
  assert.equal(g(['covered', 'few', 'covered', 'covered']), 'B');
  assert.equal(g(['covered', 'none', 'covered', 'covered']), 'C');
  assert.equal(g(['none', 'none', 'none', 'covered']), 'D');
});

test('#597 tests: whole after a probe, and a step down when tests fail today or a break on purpose went unnoticed', () => {
  const g = (probe) => box(grade(facts('healthy', { probe: { asOf: RUN, failingTests: 0, unnoticedBreak: false, ...probe } })), 'tests');
  const clean = g({});
  assert.equal(clean.partial, false);
  assert.equal(clean.grade, 'A');
  assert.equal(g({ failingTests: 2 }).grade, 'B');
  assert.equal(g({ unnoticedBreak: true }).grade, 'B');
});

test('#597 tests: "not known yet" when the tests cannot be linked to the code', () => {
  const b = box(grade(facts('healthy', { tests: tests([], 25) })), 'tests');
  assert.equal(b.known, false);
  assert.equal(b.grade, null);
  assert.ok(typeof b.missing === 'string' && b.missing.length > 0);
});

// --- activity: how long half the pull requests take, about the team ------------------------------------------------

test('#597 activity: the median time to close a pull request decides (a day A, two B, a week C, a month D, more E)', () => {
  const g = (hours) => box(grade(facts('healthy', { activity: activity(pulls(hours)) })), 'activity').grade;
  assert.equal(g([10, 12, 20, 8, 16]), 'A');
  assert.equal(g([30, 36, 40, 44, 34]), 'B');
  assert.equal(g([100, 120, 90, 110, 130]), 'C');
  assert.equal(g([300, 400, 350, 380, 320]), 'D');
  assert.equal(g([1000, 1100, 900, 1200, 950]), 'E');
});

test('#597 activity: a pull request open for more than twice the median takes a step down', () => {
  const list = pulls([30, 36, 40, 44, 34]);
  list.push({ number: 99, author: 'ana', createdAt: ago(5), closedAt: null });
  assert.equal(box(grade(facts('healthy', { activity: activity(list) })), 'activity').grade, 'C');
});

test('#597 activity: fewer than 5 pull requests in 30 days is "not known yet"', () => {
  const b = box(grade(facts('healthy', { activity: activity(pulls([10, 12, 20])) })), 'activity');
  assert.equal(b.known, false);
  assert.equal(b.grade, null);
  assert.ok(typeof b.missing === 'string' && b.missing.length > 0);
});

test('#597 activity is about the whole team, never about a person', () => {
  const authors = ['zuleica-unique', 'xerxes-unique', 'wanda-unique'];
  const b = box(grade(facts('healthy', { activity: activity(pulls([10, 12, 20, 8, 16, 300], authors)) })), 'activity');
  const text = JSON.stringify(b);
  for (const name of authors) assert.equal(text.includes(name), false, `${name} is not in the box`);
});

// --- no data, no grade ----------------------------------------------------------------------------------------------

test('#597 no data, no grade: each box with no analysis says "not known yet" and what is missing, at the end', () => {
  const result = grade({ security: null, quality: null, tests: null, probe: null, activity: null });
  assert.deepEqual(result.boxes.map((b) => b.key).sort(), ['activity', 'quality', 'security', 'tests']);
  for (const b of result.boxes) {
    assert.equal(b.known, false, `${b.key} not known`);
    assert.equal(b.grade, null, `${b.key} no grade`);
    assert.ok(typeof b.missing === 'string' && b.missing.length > 0, `${b.key} says what is missing`);
  }
  const mixed = grade(facts('bleeding', { quality: null }));
  assert.equal(mixed.boxes[mixed.boxes.length - 1].key, 'quality', 'a box not known goes to the end, not counted as bad');
});

test('#597 a security analysis that never ran is "not known yet"', () => {
  const b = box(grade(facts('healthy', { security: securityStore([], null) })), 'security');
  assert.equal(b.known, false);
  assert.equal(b.grade, null);
});

test('#597 each box says from when its facts are', () => {
  const result = grade(facts('bleeding', { probe: { asOf: '2026-12-09T08:00:00.000Z', failingTests: 0, unnoticedBreak: false } }));
  assert.equal(box(result, 'security').asOf, RUN);
  assert.equal(box(result, 'quality').asOf, RUN);
  assert.equal(box(result, 'activity').asOf, RUN);
  assert.ok(box(result, 'tests').asOf, 'the tests box has a date');
});

// --- the three suggestions -----------------------------------------------------------------------------------------

test('#597 three suggestions from the facts: what to start with, important, safe to do first', () => {
  const result = grade(facts('bleeding'));
  assert.deepEqual(result.suggestions.map((s) => s.kind), ['start', 'important', 'safe']);
  for (const s of result.suggestions) {
    assert.ok(typeof s.title === 'string' && s.title.length > 0, 'a title');
    assert.ok(['security', 'quality', 'tests', 'activity'].includes(s.box), `a box: ${s.box}`);
  }
  const worst = result.boxes[0];
  assert.equal(box(result, result.suggestions[0].box).grade, worst.grade, 'start with the worst box');
});

test('#597 the suggestions need no model: the same facts give the same answer, at once', () => {
  const a = grade(facts('bleeding'));
  assert.equal(typeof a.then, 'undefined', 'not a promise');
  assert.deepEqual(grade(facts('bleeding')), a);
});

test('#597 no suggestion is about a box already in order', () => {
  const result = grade(facts('healthy'));
  assert.ok(result.suggestions.length <= 3);
  for (const s of result.suggestions) assert.notEqual(box(result, s.box).grade, 'A', `${s.box} is in order`);
});

// --- the reader: nothing new is run ---------------------------------------------------------------------------------

test('#597 reading the grades of a project with no stored analysis says "not known yet" for every box', async () => {
  const { readProjectGrades } = project();
  assert.equal(typeof readProjectGrades, 'function', 'domains/project exports readProjectGrades');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'grades-597-'));
  try {
    const result = await readProjectGrades(root, 'loja-web', { now: NOW });
    assert.equal(result.boxes.length >= 4, true);
    for (const b of result.boxes) {
      assert.equal(b.known, false, `${b.key} not known`);
      assert.ok(typeof b.missing === 'string' && b.missing.length > 0, `${b.key} says what is missing`);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('#597 reading the grades uses the security findings the analysis already keeps, and their date', async () => {
  const { readProjectGrades } = project();
  assert.equal(typeof readProjectGrades, 'function', 'domains/project exports readProjectGrades');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'grades-597-'));
  try {
    const dir = path.join(root, 'security', 'loja-web');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'findings.json'), JSON.stringify(securityStore([secret()])));
    const result = await readProjectGrades(root, 'loja-web', { now: NOW });
    const b = box(result, 'security');
    assert.equal(b.grade, 'D');
    assert.equal(b.asOf, RUN);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
