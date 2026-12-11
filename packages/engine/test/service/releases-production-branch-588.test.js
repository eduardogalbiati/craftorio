// #588 a version starts on the project's WORK branch and knows its PRODUCTION branch: releases:start passes
// base_branch (runDefaults.base_branch) and production_branch (project.productionBranch); a project with one branch
// starts as today (#500). packages/engine/service/areas/releases.js; a real clone with a bare origin, simulated runs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { fixture, git } = require('../worktree-helpers');
const { makeService, until } = require('./helpers');

const RELEASE_FIXTURE = `apiVersion: craftorio/v1
kind: Workflow
metadata:
  name: release
inputs:
  task: { type: string, default: "" }
  version: { type: string, default: "" }
  base_branch: { type: string, default: "" }
  production_branch: { type: string, default: "" }
agents:
  a: { provider: claude, model: m, session: ephemeral }
steps:
  - id: check
    agent: a
    prompt: "check {{ inputs.version }} on {{ inputs.base_branch }} for {{ inputs.production_branch }}"
`;

// resolves with the inputs the simulated release run started with; patch: the project's settings
async function releaseInputs(t, patch) {
  const f = fixture(t, 'canonical');
  if (!f) return t.skip('no canonical path spelling on this machine');
  git(f.repo, 'checkout', '-q', '-b', 'develop');
  git(f.repo, 'push', '-q', '-u', 'origin', 'develop');
  git(f.repo, 'checkout', '-q', 'main');
  const { service, api } = makeService(t);
  fs.writeFileSync(path.join(service.workspace().workflows, 'release.yaml'), RELEASE_FIXTURE);
  const p = await api['projects:create']({ name: 'Rel588', folder: f.repo });
  if (patch) await api['projects:update']({ id: p.id, patch });
  const events = [];
  const onEv = (ev) => events.push(ev);
  service.events.on('run:event', onEv);
  t.after(() => service.events.off('run:event', onEv));
  const { runId } = await api['releases:start']({ projectId: p.id, version: '1.4.0', simulated: true });
  await until(() => events.some((e) => e.run_id === runId && e.type === 'workflow.finished'));
  return events.find((e) => e.run_id === runId && e.type === 'workflow.started')?.inputs || {};
}

test('#588 a version of a two-branch project checks the work branch and knows the production branch', async (t) => {
  const inputs = await releaseInputs(t, { runDefaults: { base_branch: 'develop' }, productionBranch: 'main' });
  assert.equal(inputs.base_branch, 'develop');
  assert.equal(inputs.production_branch, 'main');
});

test('#588 a version of a one-branch project starts as today, with no production branch', async (t) => {
  const inputs = await releaseInputs(t, null);
  assert.equal(inputs.base_branch, 'main');
  assert.ok(!inputs.production_branch, `production_branch: ${JSON.stringify(inputs.production_branch)}`);
});
