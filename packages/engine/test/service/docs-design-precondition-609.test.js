// #609 what an issue calls its design is a precondition, not a detail. A run of a workflow that declares
// docs_folder reads the project's documents repository from its clone on this machine:
// - the clone is brought up to date (fetched and fast-forwarded) at the run's start, so a design pushed to the
//   documents repository after the clone was made is there for the agents;
// - a design folder the issue names in the documents repository and that is not there stops the run at a gate
//   before any agent works (what is missing, where it was looked for);
// - a file the issue marks as new is not looked for: the run goes on as before.
// Seam: the service's channels (makeService, a scratch workspace, CRAFTORIO_SIMULATION_ONLY, mock turns); git runs
// on local file:// repositories only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { makeService, watchRuns, watchTurns } = require('./helpers');
const { makeRepo } = require('../repo-workflow-fixtures-485');
const projects = require('../../domains/project/projects');
const { cloned } = require('../project/clone-wait');

// One agent turn; it reads the documents repository (docs_repo) like fix.yaml's and feature.yaml's agents.
const DOCS_WORKFLOW = `apiVersion: craftorio/v1
kind: Workflow
metadata:
  name: fixture-docs-609
inputs:
  task: { type: string, required: true }
  repo_path: { type: string, required: true }
  docs_repo: { type: string, default: "" }
  docs_folder: { type: string, default: "" }
  docs_branch: { type: string, default: "" }
agents:
  a: { provider: claude, model: m, session: ephemeral }
steps:
  - id: work
    agent: a
    prompt: "{{ inputs.task }}"
`;

const designTask = (name, extra = '') => `Build the question component.\n\nThe design is in \`assets/issues/${name}/\` of the documents repository.${extra}`;
const issueOf = (number, body) => ({ number, title: `Issue ${number}`, state: 'open', url: `https://github.com/o/r/issues/${number}`, body, labels: [], assignees: [], tasks: { done: 0, total: 0 } });

// The documents repository (its origin and the workspace's clone of it) and a product whose Settings point there.
async function docsSetup(t) {
  const { service, api } = makeService(t);
  const ws = service.workspace();
  fs.writeFileSync(path.join(ws.workflows, 'fixture-docs-609.yaml'), DOCS_WORKFLOW);
  const origin = makeRepo(t, { 'intents/README.md': '# intents\n' });
  const docs = await api['projects:create']({ name: 'craftorio-docs', repo: pathToFileURL(origin.dir).href });
  const docsProject = await cloned(projects, ws.projects, docs.id);
  assert.equal(docsProject.status, 'ready');
  const product = makeRepo(t, { 'src/app.js': 'module.exports = 1;\n' });
  const project = await api['projects:create']({ name: 'Product', folder: product.dir });
  await api['projects:update']({ id: project.id, patch: { docs: { mode: 'repo', project: docs.id, folder: 'intents' } } });
  return { service, api, origin, clone: docsProject.folder, product, project };
}

const headOf = (repo, dir) => repo.git('-C', dir, 'rev-parse', 'HEAD');

async function settled(watched, runId) {
  for (let i = 0; i < 400 && !watched.gates.has(runId) && !watched.finished.has(runId); i++) await new Promise((r) => setTimeout(r, 25));
  return { gate: watched.gates.has(runId), finished: watched.finished.get(runId) || null };
}

test('#609 a stale clone of the documents repository is fast-forwarded at the run\'s start: the design pushed since is there', async (t) => {
  const { service, api, origin, clone, product, project } = await docsSetup(t);
  // the design reaches the documents repository after the clone was made (the clone is "13 hours old")
  origin.write({ 'assets/issues/question-609/design.html': '<div class="question"></div>\n' });
  const pushed = origin.commit('design of the question component');
  assert.notEqual(headOf(origin, clone), pushed, 'precondition: the clone is behind its origin');
  const watched = watchRuns(service);
  const { runId } = await api['run:start']({ file: 'fixture-docs-609.yaml', inputs: { task: designTask('question-609'), repo_path: product.dir }, mock: true, projectId: project.id, issues: [issueOf(609, designTask('question-609'))] });
  await settled(watched, runId);
  assert.equal(headOf(origin, clone), pushed, 'the clone was fast-forwarded to its origin');
  assert.ok(fs.existsSync(path.join(clone, 'assets', 'issues', 'question-609', 'design.html')), 'the design is in the clone the agents read');
});

test('#609 a design folder the issue names that is not in the documents repository stops the run at a gate before any agent works', async (t) => {
  const { service, api, product, project } = await docsSetup(t);
  const watched = watchRuns(service);
  const working = watchTurns(service);
  const task = designTask('missing-609');
  const { runId } = await api['run:start']({ file: 'fixture-docs-609.yaml', inputs: { task, repo_path: product.dir }, mock: true, projectId: project.id, issues: [issueOf(610, task)] });
  const end = await settled(watched, runId);
  assert.deepEqual([end.gate, end.finished], [true, null], 'the run waits at a gate instead of going on without the design');
  assert.equal(working.has(runId), false, 'no agent worked before the gate');
});

// guard: what must not change
test('#609 a design file the issue marks as new is not looked for: the run goes on to its agents', async (t) => {
  const { service, api, product, project } = await docsSetup(t);
  const watched = watchRuns(service);
  const task = 'Build the question component.\n\nCreate the new file `assets/issues/new-609/design.html` (new) in the documents repository.';
  const { runId } = await api['run:start']({ file: 'fixture-docs-609.yaml', inputs: { task, repo_path: product.dir }, mock: true, projectId: project.id, issues: [issueOf(611, task)] });
  const end = await settled(watched, runId);
  assert.deepEqual([end.gate, end.finished], [false, 'success']);
});
