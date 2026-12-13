// #290: the project setting that lets the app push the documents repository (Project Settings › Documents,
// "Commit and push automatically"): off by default. #652 lets the product's own documents folder publish too.
// Acceptance tests written before the code.
//
// The interface these tests assume:
// - projects.js cleanDocs (updateProject's `docs`): { mode: 'repo', project, folder, push: true } keeps `push: true`;
//   push missing / not a boolean → no `push` key (off is the default, the record unchanged); since #652 an
//   explicit `push: false` is kept and { mode: 'project' } keeps `push: true` (its documents folder only).
// - docs-location.js docsLocation(...) → also `push`: true only for { mode: 'repo', push: true } with a separate
//   repository, else false.
// - docsRunInputs(location) → also `docs_push`: 'yes' when location.push and location.separate, else 'no'.
//   (docs-location-259.test.js's deepEquals gain `push: false` / `docs_push: 'no'`.)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeRepo } = require('../repo-workflow-fixtures-485');
const projects = require('../../domains/project/projects');
const { docsLocation, docsRunInputs } = require('../../domains/project/docs-location');

function projectsDir(t, records) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-290-projects-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const r of records) fs.writeFileSync(path.join(dir, `${r.id}.json`), JSON.stringify(r, null, 2));
  return dir;
}

test('#290 cleanDocs keeps push: true for documents in another project\'s repository', (t) => {
  const dir = projectsDir(t, [{ id: 'app', name: 'App', folder: '/x/app' }, { id: 'docs', name: 'Docs', folder: '/x/docs' }]);
  const set = (docs) => projects.updateProject(dir, 'app', { docs }).docs;
  assert.deepEqual(set({ mode: 'repo', project: 'docs', folder: 'intents', push: true }), { mode: 'repo', project: 'docs', folder: 'intents', push: true });
});

// #652: an explicit `push: false` is now kept (the person's off beats the manifest's on), and the product's own
// repository keeps `push: true` (only its documents folder is published): see docs-location-publish-652.test.js.
test('#290 cleanDocs: push missing or not a boolean is no push key (off by default)', (t) => {
  const dir = projectsDir(t, [{ id: 'app', name: 'App', folder: '/x/app' }, { id: 'docs', name: 'Docs', folder: '/x/docs' }]);
  const set = (docs) => projects.updateProject(dir, 'app', { docs }).docs;
  const plain = { mode: 'repo', project: 'docs', folder: 'intents' };
  assert.deepEqual([set({ ...plain, push: 'yes' }), set(plain)], [plain, plain]);
});

test('#290 docsLocation and docsRunInputs: push on for an external repository gives push true and docs_push yes', async (t) => {
  const docsRepo = makeRepo(t, { 'intents/.keep': '' });
  const dir = projectsDir(t, [
    { id: 'app', name: 'App', folder: '/x/app', docs: { mode: 'repo', project: 'docs', folder: 'intents', push: true } },
    { id: 'docs', name: 'Docs', folder: docsRepo.dir },
  ]);
  const loc = docsLocation(dir, 'app');
  const inputs = await docsRunInputs(loc);
  assert.deepEqual([loc.push, inputs.docs_push, inputs.docs_repo], [true, 'yes', docsRepo.dir]);
});

test('#290 docsLocation and docsRunInputs: push off by default', async (t) => {
  const docsRepo = makeRepo(t, { 'intents/.keep': '' });
  const dir = projectsDir(t, [
    { id: 'app', name: 'App', folder: '/x/app', docs: { mode: 'repo', project: 'docs', folder: 'intents' } },
    { id: 'docs', name: 'Docs', folder: docsRepo.dir },
  ]);
  const off = docsLocation(dir, 'app');
  assert.deepEqual([off.push, (await docsRunInputs(off)).docs_push], [false, 'no']);
});
