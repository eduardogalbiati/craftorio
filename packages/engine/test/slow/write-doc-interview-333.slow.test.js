// #333 Write doc's interview, unattended. A whole simulated run of workflows/write-doc.yaml (mock provider, no
// worktree) for an intent with the input `interview` on, every gate answered as `npm run run -- --mock
// --auto-approve` answers it (scripts/run.js autoAnswer: the gate's first choice, answered as 'auto'): the run must
// end, the interview asked once and the draft written, never looping between the interview and its answers gate
// (the review found that the gate's first choice, "adjust", sent it back to the interview for ever).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { WorkflowRun } = require('../../engine/workflow');

process.env.CRAFTORIO_MOCK_DELAY_SCALE = '0.02';
const { root, until } = require('../engine-helpers');

const FILE = path.join(root, 'workflows', 'write-doc.yaml');
// a bound well above a normal mock run of write-doc (seconds), well below the test's own timeout
const BOUND_MS = 60000;
// the most visits of the interview an unattended run may make (one; a second would be an adjustment nobody typed)
const MAX_INTERVIEWS = 1;

test('#333 write-doc: an intent with the interview on, every gate auto-approved, ends with its draft written', { timeout: BOUND_MS + 30000 }, async (t) => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'proj-333-'));
  const runsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'runs-333-'));
  t.after(() => {
    fs.rmSync(project, { recursive: true, force: true });
    fs.rmSync(runsDir, { recursive: true, force: true });
  });
  const run = new WorkflowRun({
    file: FILE,
    inputs: { project_path: project, item: '2026-12-07-export-csv', document: 'intent', interview: true },
    mock: true, runsDir,
  });
  const events = [];
  run.on('event', (ev) => {
    events.push(ev);
    if (ev.type === 'approval.requested') {
      const answer = ev.choices ? (ev.by === 'agent' && ev.default) || ev.choices[0].id : true;
      setImmediate(() => run.resolveApproval(ev.approval_id, answer, 'auto'));
    }
  });
  let done = false;
  const started = run.start().finally(() => { done = true; });
  t.after(async () => { if (!done) { run.stop(); await started.catch(() => {}); } });

  const visits = (id) => events.filter((e) => e.type === 'step.started' && e.step_id === id).length;
  await until(() => done || visits('interview') > MAX_INTERVIEWS, BOUND_MS).catch(() => {});
  const path_ = events.filter((e) => e.type === 'step.transition').map((e) => `${e.from}>${e.to}`).join(', ');
  assert.equal(visits('interview'), MAX_INTERVIEWS, `the interview is asked once: ${path_}`);
  assert.equal(done, true, `the run ends: ${path_}`);
  assert.equal(visits('draft') >= 1, true, `the draft is written: ${path_}`);
});
