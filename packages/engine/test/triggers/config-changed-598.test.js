// #598 The probe launched again after the project's settings or CI changed: the config_changed trigger.
// Seam: domains/triggers/triggers.js configEvents({ fingerprint, stateDir, project }) → the events to match
// (matchEvent): none on the first reading, one when the fingerprint changed, none for the same or no fingerprint.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const triggers = () => require('../../domains/triggers/triggers');

function stateDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'config-changed-598-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('#598 config_changed: the first reading makes no event, a change makes one', (t) => {
  const { configEvents } = triggers();
  const dir = stateDir(t);
  assert.deepEqual(configEvents({ fingerprint: 'ci-v1', stateDir: dir, project: 'shop' }), []);
  assert.deepEqual(configEvents({ fingerprint: 'ci-v1', stateDir: dir, project: 'shop' }), [], 'the same settings: none');
  const events = configEvents({ fingerprint: 'ci-v2', stateDir: dir, project: 'shop' });
  assert.equal(events.length, 1);
  assert.equal(events[0].kind, 'config_changed');
  assert.equal(typeof events[0].id, 'string');
  assert.ok(events[0].files.includes('.craftorio/project.yaml'));
});

test('#598 config_changed: no fingerprint makes no event and keeps no state', (t) => {
  const { configEvents } = triggers();
  const dir = stateDir(t);
  assert.deepEqual(configEvents({ fingerprint: null, stateDir: dir, project: 'shop' }), []);
  assert.deepEqual(fs.readdirSync(dir), []);
  // the first real reading after it is still the first: no event
  assert.deepEqual(configEvents({ fingerprint: 'ci-v1', stateDir: dir, project: 'shop' }), []);
});

test('#598 config_changed: each project keeps its own settings', (t) => {
  const { configEvents } = triggers();
  const dir = stateDir(t);
  configEvents({ fingerprint: 'a', stateDir: dir, project: 'shop' });
  assert.deepEqual(configEvents({ fingerprint: 'b', stateDir: dir, project: 'blog' }), [], 'blog\'s first reading');
  assert.equal(configEvents({ fingerprint: 'b', stateDir: dir, project: 'shop' }).length, 1);
});

test('#598 config_changed: a rule for it matches its event, and only its own kind', (t) => {
  const { configEvents, matchEvent } = triggers();
  const dir = stateDir(t);
  configEvents({ fingerprint: 'a', stateDir: dir, project: 'shop' });
  const [event] = configEvents({ fingerprint: 'b', stateDir: dir, project: 'shop' });
  assert.equal(matchEvent({ on: 'config_changed', workflow: 'probe' }, event), true);
  assert.equal(matchEvent({ on: 'ci_failed', workflow: 'probe' }, event), false);
});
