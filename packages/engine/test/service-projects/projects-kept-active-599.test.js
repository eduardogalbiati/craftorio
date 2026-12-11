// #599 (the owner's decision): the projects that exist when this version first opens a workspace stay active, their
// old wizard finished or not; done once and recorded, so a project created later is active only once its setup ends.
// A refused run says how to finish the setup; the triggers' status says the project is still being configured.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const projects = require('../../domains/project/projects');
const { makeService } = require('../service/helpers');

const MARKER = '.kept-active-599';
const UNFINISHED = { onboarding: { step: 'analysis', picks: {}, finished: false } };
const FINISHED = { onboarding: { step: 'review', picks: {}, finished: true } };

function writeRecord(ws, id, extra) {
  fs.writeFileSync(path.join(ws.projects, `${id}.json`), JSON.stringify({ name: id, folder: path.join(ws.root, 'nowhere', id), ...extra }));
}
const activeOf = (ws, id) => projects.readProject(ws.projects, id).active;

test('#599 the projects of before stay active once; a project created later waits for its setup', (t) => {
  const { service } = makeService(t);
  const ws = service.workspace();
  // the workspace as an older version left it: no marker, an old unfinished and an old finished project
  fs.rmSync(path.join(ws.projects, MARKER), { force: true });
  writeRecord(ws, 'old-unfinished', UNFINISHED);
  writeRecord(ws, 'old-finished', FINISHED);
  assert.equal(activeOf(ws, 'old-unfinished'), false);

  service.setWorkspace(ws); // this version opens it for the first time
  assert.equal(activeOf(ws, 'old-unfinished'), true);
  assert.equal(activeOf(ws, 'old-finished'), true);
  assert.ok(fs.existsSync(path.join(ws.projects, MARKER)));

  // a project created from now on, its setup not finished: not active, also after the workspace opens again
  writeRecord(ws, 'new-unfinished', UNFINISHED);
  service.setWorkspace(ws);
  assert.equal(activeOf(ws, 'new-unfinished'), false);
  // the old one going through the questions again stays active
  projects.updateProject(ws.projects, 'old-unfinished', UNFINISHED);
  assert.equal(activeOf(ws, 'old-unfinished'), true);
});

test('#599 a fresh workspace keeps nothing active: its first project waits for its setup', (t) => {
  const { service } = makeService(t);
  const ws = service.workspace();
  assert.ok(fs.existsSync(path.join(ws.projects, MARKER)));
  writeRecord(ws, 'first', UNFINISHED);
  assert.deepEqual(projects.keepProjectsActive(ws.projects), []);
  assert.equal(activeOf(ws, 'first'), false);
});

test('#599 a refused run names the way to finish the setup; the triggers say the project is being configured', async (t) => {
  const { service, api } = makeService(t);
  const ws = service.workspace();
  writeRecord(ws, 'setting-up', UNFINISHED);
  await assert.rejects(async () => api['run:start']({ file: 'fixture-service.yaml', inputs: {}, mock: true, projectId: 'setting-up' }), /still being configured.*Continue/);
  assert.equal(api['triggers:status']({ projectId: 'setting-up' }).configuring, true);
  projects.updateProject(ws.projects, 'setting-up', FINISHED);
  assert.equal(api['triggers:status']({ projectId: 'setting-up' }).configuring, false);
});
