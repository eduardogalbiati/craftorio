// #714: read-only Oracle tools drill into a saved run rather than the project's checkout.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { callTool, oracleTools } = require('../../domains/oracle/oracle-tools');
const {
  gateRun, git, RUN_ID, HEADER_FAILURE, HEADER_DETAIL, TIMEOUT_FAILURE, TIMEOUT_DETAIL,
} = require('../fixtures/oracle-gate-714');

function toolsFor(runDir) {
  return oracleTools({
    runFolder: (runId) => {
      assert.equal(runId, RUN_ID);
      return runDir;
    },
  });
}

async function read(tools, name, args) {
  const result = await callTool(tools, name, { runId: RUN_ID, ...args });
  assert.equal(result.isError, false, result.text);
  return result.text;
}

test('#714 run_worktree_file and run_diff read the run branch by run ID', async (t) => {
  const { runDir } = gateRun(t);
  const tools = toolsFor(runDir);
  const file = await read(tools, 'run_worktree_file', { path: 'router.txt' });
  assert.match(file, /run checkout contents/);
  assert.doesNotMatch(file, /base checkout contents/);

  const diff = await read(tools, 'run_diff', {});
  assert.match(diff, /\+run checkout contents/);
  assert.match(diff, /-base checkout contents/);
  assert.doesNotMatch(diff, /base-only.txt/);
});

test('#714 run_test_output gives the selected failure with its full diagnostic', async (t) => {
  const { runDir } = gateRun(t);
  const [name, file] = HEADER_FAILURE;
  const output = await read(toolsFor(runDir), 'run_test_output', { file, test: name });

  assert.ok(output.includes(HEADER_FAILURE[2]));
  assert.ok(output.includes(HEADER_DETAIL), 'the detail omitted from the brief is available on demand');
  assert.ok(!output.includes(TIMEOUT_FAILURE[0]));
  assert.ok(!output.includes(TIMEOUT_DETAIL));
});

test('#714 run_events returns even the older visits of the requested step', async (t) => {
  const { runDir, events, writeEvents } = gateRun(t);
  const earlier = { ...events[5], visit: 1, output: { message: 'An earlier suite result' } };
  const later = events[5];
  const interleaved = Array.from({ length: 220 }, (_, i) => ({
    ...events[4], visit: i + 2, output: { message: 'Unrelated draft output' },
  }));
  writeEvents([...events.slice(0, 5), earlier, ...interleaved, later, events[6]]);

  const output = await read(toolsFor(runDir), 'run_events', { stepId: 'suite' });
  const selected = JSON.parse(output);
  assert.deepEqual(selected.map((event) => event.step_id), ['suite', 'suite']);
  assert.deepEqual(selected.map((event) => event.output.message), [
    'An earlier suite result', 'Latest verification stopped on headers',
  ]);
});

test('#714 a diff write option is refused before it can create a file', async (t) => {
  const { runDir, worktree } = gateRun(t);
  const tools = toolsFor(runDir);
  await read(tools, 'run_diff', {});
  const destination = path.join(worktree, 'forbidden.patch');
  const result = await callTool(tools, 'run_diff', { runId: RUN_ID, args: [`--output=${destination}`] });

  assert.equal(result.isError, true, 'the write request must be refused explicitly');
  assert.equal(fs.existsSync(destination), false);
});

test('#714 drill-down tools bound oversized results before returning them to the Oracle', async (t) => {
  const { runDir, worktree, events, writeEvents } = gateRun(t);
  const large = 'long diagnostic information\n'.repeat(20000);
  const filename = 'large.txt';
  fs.writeFileSync(path.join(worktree, filename), large);
  git(worktree, 'add', filename);
  git(worktree, 'commit', '-qm', 'Add a large branch file');
  fs.appendFileSync(path.join(runDir, 'logs', 'suite-2.log'), '    ' + large.replaceAll('\n', '\n    '));
  const largeSuite = { ...events[5], output: { ...events[5].output, details: large } };
  writeEvents([...events.slice(0, 5), largeSuite, events[6]]);

  const tools = toolsFor(runDir);
  for (const [name, args] of [
    ['run_worktree_file', { path: filename }],
    ['run_diff', {}],
    ['run_test_output', { file: TIMEOUT_FAILURE[1], test: TIMEOUT_FAILURE[0] }],
    ['run_events', { stepId: 'suite' }],
  ]) {
    const tool = tools.find((candidate) => candidate.name === name);
    assert.ok(tool, `Missing tool: ${name}`);
    const output = await tool.run({ runId: RUN_ID, ...args });
    assert.ok(Buffer.byteLength(String(output), 'utf8') < 128 * 1024, `${name} returned an oversized response`);
  }
});
