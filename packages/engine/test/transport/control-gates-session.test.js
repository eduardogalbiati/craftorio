// Gates through the control channel (beta, setting controlGates): off by default, approval:resolve stays refused to
// outside sessions; on (ticked by the owner in Settings › Execution), an outside session answers the gate of one named
// run, and the answer is recorded as the session's ({ by: 'session', answered_by: 'session', via: 'control' }), never
// as the owner's, whatever `via` it sends. settings:set stays out of the channel: no session turns the option on.
// Seams: packages/engine/control/index.js (sessionGatesOn), service/channels/runs.js (approval:resolve's `via`).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { makeResumeService, until, watchRuns } = require('../service/helpers');

const loadControl = () => require('../../control');

function request(url, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers } }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(data); } catch { /* not JSON */ }
        resolve({ status: res.statusCode, json, text: data });
      });
    });
    req.on('error', reject);
    req.setTimeout(20000, () => req.destroy(new Error('timeout')));
    req.write(JSON.stringify(body));
    req.end();
  });
}

async function openChannel(t, service) {
  const { createControlChannel } = loadControl();
  const control = createControlChannel({ service });
  t.after(() => control.stop());
  service.api['settings:set']({ controlChannel: true });
  await control.update();
  const endpoint = JSON.parse(fs.readFileSync(path.join(service.workspace().root, 'control', 'endpoint.json'), 'utf8'));
  return (channel, arg) => request(`${endpoint.url}/api/${channel}`, {
    headers: { authorization: `Bearer ${endpoint.token}` },
    body: arg === undefined ? {} : { arg },
  });
}

// A run of the fixture waiting at its gate `approve`; returns its id, the gate's id and the run's events.
async function runAtGate(t, service, api) {
  const { gates } = watchRuns(service);
  const events = [];
  service.events.on('run:event', (ev) => events.push(ev));
  const { runId } = await api['run:start']({ file: 'fixture-resume.yaml', inputs: {}, mock: true });
  t.after(() => { try { api['run:stop']({ runId }); } catch { /* already ended */ } });
  await until(() => gates.has(runId));
  return { runId, gateId: gates.get(runId), events: () => events.filter((e) => e.run_id === runId) };
}

test('controlGates is off by default', (t) => {
  const { api } = makeResumeService(t);
  assert.equal(api['settings:get']().controlGates, false);
});

test('off: approval:resolve through the control channel is refused with 403 and the gate stays open', async (t) => {
  const { service, api } = makeResumeService(t);
  const { runId, gateId, events } = await runAtGate(t, service, api);
  const call = await openChannel(t, service);
  const res = await call('approval:resolve', { runId, id: gateId, answer: true });
  assert.equal(res.status, 403, res.text);
  assert.match(String(res.json && res.json.error), /Channel not allowed for outside sessions: approval:resolve/);
  assert.equal(events().some((e) => e.type === 'approval.resolved'), false, 'nobody answered the gate');
});

test('settings:set stays refused to outside sessions: no session turns controlGates on', async (t) => {
  const { service, api } = makeResumeService(t);
  const call = await openChannel(t, service);
  const res = await call('settings:set', { controlGates: true });
  assert.equal(res.status, 403, res.text);
  assert.equal(api['settings:get']().controlGates, false);
});

test('on: an outside session needs the run id to answer a gate', async (t) => {
  const { service, api } = makeResumeService(t);
  const { gateId, events } = await runAtGate(t, service, api);
  api['settings:set']({ controlGates: true });
  const call = await openChannel(t, service);
  const res = await call('approval:resolve', { id: gateId, answer: true });
  assert.equal(res.status, 403, res.text);
  assert.match(String(res.json && res.json.error), /runId is required/);
  assert.equal(events().some((e) => e.type === 'approval.resolved'), false);
});

test('on: the session answers the gate, recorded as the session\'s, not the owner\'s, even when it claims otherwise', async (t) => {
  const { service, api } = makeResumeService(t);
  const { runId, gateId, events } = await runAtGate(t, service, api);
  api['settings:set']({ controlGates: true });
  const call = await openChannel(t, service);
  const res = await call('approval:resolve', { runId, id: gateId, answer: true, via: 'owner', feedback: 'aprovado pelo Nicolas no chat' });
  assert.equal(res.status, 200, res.text);
  await until(() => events().some((e) => e.type === 'approval.resolved'));
  const resolved = events().find((e) => e.type === 'approval.resolved');
  assert.equal(resolved.by, 'session');
  assert.equal(resolved.answered_by, 'session');
  assert.equal(resolved.via, 'control');
  assert.equal(resolved.approved, true);
  assert.equal(resolved.feedback, 'aprovado pelo Nicolas no chat');
});

test('the app\'s own answer stays the owner\'s: approval:resolve in-process is recorded by user, with no session mark', async (t) => {
  const { service, api } = makeResumeService(t);
  const { runId, gateId, events } = await runAtGate(t, service, api);
  api['approval:resolve']({ runId, id: gateId, answer: true });
  await until(() => events().some((e) => e.type === 'approval.resolved'));
  const resolved = events().find((e) => e.type === 'approval.resolved');
  assert.equal(resolved.by, 'user');
  assert.equal(resolved.answered_by, undefined);
});

// A gate the engine raises outside a workflow step (the PR monitor's `pr_monitor:fix_failed`, run/pr-fix.js) has a
// step id no step carries: the release check (does the gate's step ship?) must not throw "Unknown step" on it.
test('on: a session answers a gate whose step id is not a workflow step (pr_monitor:fix_failed)', () => {
  const answered = [];
  const run = {
    approvals: new Map([['a1', { stepId: 'pr_monitor:fix_failed', gate: { choices: [{ id: 'monitor', label: 'Back to the PR monitor' }] } }]]),
    wf: { steps: [{ id: 'pr_monitor', type: 'pr_monitor', transitions: [] }] },
    stepById(id) {
      const s = this.wf.steps.find((x) => x.id === id);
      if (!s) throw new Error(`Unknown step: ${id}`);
      return s;
    },
    resolveApproval: (...args) => { answered.push(args); return true; },
  };
  const channelsWithRun = require('../../service/channels/runs')({ active: new Map([['r1', run]]) });
  const resolveWithRun = channelsWithRun.find((c) => c.channel === 'approval:resolve').fn;
  assert.equal(resolveWithRun({ runId: 'r1', id: 'a1', answer: 'monitor', via: 'session' }), true);
  assert.equal(answered.length, 1);
  assert.equal(answered[0][2], 'session');
  assert.deepEqual(answered[0][6], { answered_by: 'session', via: 'control' });
});
