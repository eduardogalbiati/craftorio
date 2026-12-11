// #599: the import's readings, each read by code from the project's folder, each fact with where it was seen, and what
// a question waits for. Acceptance tests, written before the code, on the import's test repositories
// (test/fixtures/team-repos.js); no AI.
//
// API assumed (implement these names):
// - packages/engine/domains/project/import-readings.js exports
//     READINGS: the readings' ids, in the order they run: history, branches, ci, tests, docs (README, CONTRIBUTING,
//       AGENTS.md, CLAUDE.md and the AI tools' folders, read as information, never obeyed), sensitive (folders
//       whose names say payments, login, migrations or infrastructure);
//     read(id, { folder }) -> Promise<{ facts: [{ key, value, where }] }>: code only (git and files), never a model;
//       `key` is a fact of @craftorio/shared/import-rules-data.js FACT_VALUES when the reading gives one (history,
//       people, landing, testBranch, releaseBranches, ci, mainPublishes, versions, rc, tagPublishes, tests,
//       sensitive), another name for what the rules do not read (the docs); `where` (a non-empty string) is where
//       it was seen: the file or folder relative to the project (".github/workflows/test.yml", "package.json",
//       "src/payments"), or the git source ("git log", "git branch"). A folder without git or without the file
//       read resolves (no fact, or a fact saying none), never rejects. A file that usually holds secrets (.env)
//       is only seen to exist: its content is in no fact;
//     waitsFor(questionId, readings) -> { ready: boolean, readings: string[] }: `readings` maps a reading id to
//       { status: waiting | running | done | failed }; the answer names the readings the question's rules
//       (import-rules-data.js QUESTIONS, the facts its `when`s read, its earlier answers' too) still wait for
//       (waiting or running); a failed reading waits for nothing (its facts are unknown, the rules go on).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { makeCase } = require('../fixtures/team-repos');

const load = () => require('../../domains/project/import-readings');

const SIX = ['branches', 'ci', 'docs', 'history', 'sensitive', 'tests'];

function tmp(t, prefix = 'import-readings-599-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return dir;
}

// the team repository `name` built in a fresh folder → its folder
function repo(t, name) {
  const root = tmp(t);
  const dir = path.join(root, 'repo');
  fs.mkdirSync(dir);
  makeCase(name, dir, { cfgDir: root });
  return dir;
}

async function factsOf(id, folder) {
  const out = await load().read(id, { folder });
  assert.equal(Array.isArray(out?.facts), true, `read('${id}') answers { facts: [] }`);
  return out.facts;
}

const wheres = (facts) => facts.map((f) => String(f.where));
const state = (statuses) => Object.fromEntries(SIX.map((id) => [id, { status: statuses[id] || 'done' }]));

// ---- the readings ---------------------------------------------------------------------------------

test('#599 the readings are history, branches, CI, tests, README and AI instructions, sensitive folders', () => {
  assert.deepEqual([...load().READINGS].sort(), SIX);
});

test('#599 every fact of every reading says where it was seen (git-flow repository)', async (t) => {
  const folder = repo(t, 'git-flow');
  const all = [];
  for (const id of load().READINGS) all.push(...(await factsOf(id, folder)));
  assert.equal(all.length > 0, true, 'the readings found facts');
  const missing = all.filter((f) => typeof f.where !== 'string' || !f.where.trim()).map((f) => f.key);
  assert.deepEqual(missing, []);
});

test('#599 the history reading tells the project has history, seen in git', async (t) => {
  const facts = await factsOf('history', repo(t, 'alone'));
  const h = facts.find((f) => f.key === 'history');
  assert.deepEqual({ value: h?.value, seen: typeof h?.where === 'string' && h.where.length > 0 }, { value: 'yes', seen: true });
});

test('#599 the branches reading finds the test branch develop of a Git Flow repository', async (t) => {
  const facts = await factsOf('branches', repo(t, 'git-flow'));
  const b = facts.find((f) => f.key === 'testBranch');
  assert.equal(b?.value, 'yes');
  assert.equal(JSON.stringify(facts).includes('develop'), true, 'the branch name is told');
});

test('#599 the CI reading names the workflow file it read', async (t) => {
  const facts = await factsOf('ci', repo(t, 'github-flow'));
  assert.equal(wheres(facts).some((w) => w.replace(/\\/g, '/').includes('.github/workflows/test.yml')), true, JSON.stringify(wheres(facts)));
});

test('#599 the tests reading finds the test command in package.json', async (t) => {
  const facts = await factsOf('tests', repo(t, 'alone'));
  const f = facts.find((x) => x.key === 'tests');
  assert.equal(f === undefined, false, 'a tests fact');
  assert.equal(String(f.where).includes('package.json'), true, String(f.where));
});

test('#599 the docs reading tells what it read in the README and the AI instructions, with the file', async (t) => {
  const folder = repo(t, 'alone');
  fs.writeFileSync(path.join(folder, 'AGENTS.md'), '# Agents\n\nRun npm test before a commit.\n');
  fs.writeFileSync(path.join(folder, 'CLAUDE.md'), '@AGENTS.md\n');
  const w = wheres(await factsOf('docs', folder));
  assert.deepEqual(['README.md', 'AGENTS.md'].map((f) => w.some((x) => x.endsWith(f))), [true, true], JSON.stringify(w));
});

test('#599 the sensitive reading finds the payments and migrations folders, with where they are', async (t) => {
  const folder = repo(t, 'alone');
  fs.mkdirSync(path.join(folder, 'src', 'payments'), { recursive: true });
  fs.writeFileSync(path.join(folder, 'src', 'payments', 'charge.js'), 'module.exports = {};\n');
  fs.mkdirSync(path.join(folder, 'db', 'migrations'), { recursive: true });
  fs.writeFileSync(path.join(folder, 'db', 'migrations', '001.sql'), 'select 1;\n');
  const facts = await factsOf('sensitive', folder);
  const found = facts.filter((f) => f.key === 'sensitive' && f.value === 'found').map((f) => String(f.where).replace(/\\/g, '/'));
  assert.deepEqual([found.some((w) => w.includes('payments')), found.some((w) => w.includes('migrations'))], [true, true], JSON.stringify(found));
});

test('#599 the sensitive reading finds nothing in a project without such folders', async (t) => {
  const facts = await factsOf('sensitive', repo(t, 'alone'));
  assert.equal(facts.filter((f) => f.value === 'found').length, 0);
});

test('#599 a .env file is only seen to exist: its secret is in no fact of any reading', async (t) => {
  const folder = repo(t, 'alone');
  fs.writeFileSync(path.join(folder, '.env'), 'API_KEY=sk-live-599-do-not-read\n');
  const all = [];
  for (const id of load().READINGS) all.push(...(await factsOf(id, folder)));
  assert.equal(JSON.stringify(all).includes('sk-live-599-do-not-read'), false);
});

test('#599 a folder without git and without tests: every reading resolves, none rejects', async (t) => {
  const folder = repo(t, 'no-repo-no-test');
  const out = [];
  for (const id of load().READINGS) out.push(await load().read(id, { folder }).then((r) => Array.isArray(r?.facts), (e) => `rejected: ${e.message}`));
  assert.deepEqual(out, load().READINGS.map(() => true));
});

// ---- what a question waits for ---------------------------------------------------------------------

test('#599 the team question (changes) waits for the history while it is being read', () => {
  assert.deepEqual(load().waitsFor('changes', state({ history: 'running' })), { ready: false, readings: ['history'] });
});

test('#599 the team question (changes) is ready while only the tests are still being read', () => {
  assert.deepEqual(load().waitsFor('changes', state({ tests: 'running' })), { ready: true, readings: [] });
});

test('#599 the AI merge question (ai_merge) waits for the tests while they are being read', () => {
  const w = load().waitsFor('ai_merge', state({ tests: 'running' }));
  assert.deepEqual({ ready: w.ready, tests: w.readings.includes('tests') }, { ready: false, tests: true });
});

test('#599 every question is ready once every reading is done', () => {
  const { QUESTIONS } = require('@craftorio/shared/import-rules-data');
  const waiting = QUESTIONS.filter((q) => !load().waitsFor(q.id, state({})).ready).map((q) => q.id);
  assert.deepEqual(waiting, []);
});

test('#599 a failed reading waits for nothing: the question goes on with what code read', () => {
  assert.deepEqual(load().waitsFor('ai_merge', state({ tests: 'failed' })), { ready: true, readings: [] });
});
