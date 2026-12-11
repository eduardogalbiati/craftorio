// #599: a project in configuration (its onboarding not finished) is not active: no run and no roadmap starts on
// it. Acceptance tests, written before the code; simulated (mock) runs only.
//
// API assumed: run:start (runs.js startWorkflowRun) and roadmap:start (roadmap.js startRoadmap) refuse a project
// whose record has `onboarding: { finished: false }` with an error whose message says the project is still being
// configured (matches /configur/i), and start nothing; a project without an onboarding (the projects of today) or
// with it finished starts as before.
const test = require('node:test');
const assert = require('node:assert/strict');

const projects = require('../../domains/project/projects');
const roadmaps = require('../../domains/roadmap/roadmap');
const { ISSUE_WORKFLOW, makeService, roadmapProject } = require('../service/helpers');
const fs = require('fs');
const path = require('path');

const CONFIGURING = { onboarding: { step: 'analysis', picks: {}, finished: false } };

async function setup(t) {
  const { service, api } = makeService(t);
  const ws = service.workspace();
  fs.writeFileSync(path.join(ws.workflows, 'fixture-issue.yaml'), ISSUE_WORKFLOW);
  const p = await roadmapProject(api, ws, t, [1, 2], 'configuring-599');
  return { api, ws, projectId: p.id };
}

test('#599 a run does not start on a project in configuration', async (t) => {
  const { api, ws, projectId } = await setup(t);
  projects.updateProject(ws.projects, projectId, CONFIGURING);
  await assert.rejects(async () => api['run:start']({ file: 'fixture-service.yaml', inputs: {}, mock: true, projectId }), /configur/i);
  assert.equal(api['runs:active']().length, 0);
});

test('#599 a roadmap does not start on a project in configuration', async (t) => {
  const { api, ws, projectId } = await setup(t);
  await api['roadmap:save']({ projectId, stages: [{ name: 'First', items: [{ workflow: 'fixture-issue.yaml', number: 1, mock: true }] }] });
  projects.updateProject(ws.projects, projectId, CONFIGURING);
  await assert.rejects(async () => api['roadmap:start']({ projectId, simulated: true }), /configur/i);
  assert.equal(roadmaps.readRoadmap(ws.backlog, projectId)?.state === 'running', false);
});
