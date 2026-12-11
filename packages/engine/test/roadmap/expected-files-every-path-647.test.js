// #647 the Roadmap reads every path of an issue's Expected files, not only the first of each line.
// Regression test, written before the fix: parseExpectedFiles (packages/engine/engine/expected-files.js) took the first
// backticked path of each list item and dropped the others, so #613 (its folder engine/run/ second on a line) and #621
// (engine/run/transitions.js second on a line) ran side by side and their branches conflicted in transitions.js.
// Seams: parseExpectedFiles (pure) and roadmap-schedule.js filesWait / scheduleOrder (pure), as
// roadmap-schedule-files-640.test.js drives them.
const test = require('node:test');
const assert = require('node:assert/strict');

const { parseExpectedFiles } = require('../../engine/expected-files');
const { filesWait, scheduleOrder } = require('../../domains/roadmap/roadmap-schedule');

const expected = (...lines) => ['Some context.', '', '## Expected files', '', ...lines, '', '## Tasks', '', '- [ ] touch `src/not-expected.js`', ''].join('\n');

// the shape of #613's and #621's lists: the shared place is the second path of a line
const issue613 = {
  number: 613,
  body: expected(
    '- `packages/engine/engine/run/machine-steps.js`, `packages/engine/engine/run/`: the steps and their helpers',
    '- `packages/engine/test/run-steps/`: tests',
  ),
};
const issue621 = {
  number: 621,
  body: expected(
    '- `packages/engine/engine/run/engine-run.js` and `packages/engine/engine/run/transitions.js`: how a run ends',
    '- `packages/engine/test/run-kernel/`: tests',
  ),
};

test('#647 parseExpectedFiles reads every path of a line: files, folders and patterns, in any position', () => {
  assert.deepEqual(parseExpectedFiles(issue621.body), [
    'packages/engine/engine/run/engine-run.js',
    'packages/engine/engine/run/transitions.js',
    'packages/engine/test/run-kernel/',
  ]);
  assert.deepEqual(parseExpectedFiles(expected('- the screen (`fronts/desktop/src/roadmap.js`, `fronts/desktop/src/cards/*.js`) and `docs/agents/renderer.md`')), [
    'fronts/desktop/src/roadmap.js',
    'fronts/desktop/src/cards/*.js',
    'docs/agents/renderer.md',
  ]);
});

test('#647 parseExpectedFiles: one path a line reads as before', () => {
  assert.deepEqual(parseExpectedFiles(expected('- `src/a.js`: the code', '- `README.md`: a line', '- `docs/readme/` (new): a section')), [
    'src/a.js',
    'README.md',
    'docs/readme/',
  ]);
});

test('#647 parseExpectedFiles leaves out what is not a path: a bare name beside its folder, a command, a function, a setting', () => {
  assert.deepEqual(parseExpectedFiles(expected(
    '- `packages/engine/engine/` (e.g. `expected-files.js`, new): read the section',
    '- `workflows/feature.yaml`: run `npm test -w packages/engine`, call `parseExpectedFiles()`, read `allowSharedFiles`',
  )), ['packages/engine/engine/', 'workflows/feature.yaml']);
});

test('#647 #613 and #621: a folder second on a line and a file inside it second on another make one wait for the other', () => {
  const wait = filesWait(issue621, [issue613]);
  assert.equal(wait && wait.waitsFor, 613, 'transitions.js is under the engine/run/ folder #613 lists');
  const { waves } = scheduleOrder([issue613, issue621]);
  assert.deepEqual(waves, [[613], [621]]);
});

test('#647 a line with a path and a command: the path counts, the command does not', () => {
  assert.deepEqual(parseExpectedFiles(expected('- `scripts/smoke.js` (check it with `npx electron scripts/smoke.js out.png`), `scripts/lib/`')), [
    'scripts/smoke.js',
    'scripts/lib/',
  ]);
});

test('#647 the docs check asks for no more docs than before: a doc further on a line is context, not a doc to write', () => {
  const { checkExpectedDocs, expectedDocs } = require('../../engine/expected-files');
  const text = expected('- `src/app.js`: the code, as `docs/agents/engine.md` says', '- `README.md`: a line, see `docs/readme/`');
  assert.deepEqual(parseExpectedFiles(text), ['src/app.js', 'docs/agents/engine.md', 'README.md', 'docs/readme/']);
  assert.deepEqual(expectedDocs(text), ['README.md']);
  const r = checkExpectedDocs({ text, changed: ['src/app.js'] });
  assert.deepEqual([r.status, r.expected], ['missing', ['README.md']]);
});

test('#647 a folder written without its slash meets a file inside it', () => {
  const a = { number: 1, body: expected('- `src/a.js`, `packages/engine/engine/run`: the run') };
  const b = { number: 2, body: expected('- `packages/engine/engine/run/transitions.js`: how a run ends') };
  assert.equal(filesWait(b, [a])?.waitsFor, 1);
  const c = { number: 3, body: expected('- `packages/engine/engine/run-state.js`: not inside it') };
  assert.equal(filesWait(c, [a]), null);
});

test('#647 a pattern and a file it matches are the same place for the Roadmap', () => {
  const a = { number: 1, body: expected('- `src/a.js`, `packages/engine/engine/run/*.js`: the run') };
  const b = { number: 2, body: expected('- `packages/engine/engine/run/transitions.js`: how a run ends') };
  const wait = filesWait(b, [a]);
  assert.equal(wait && wait.waitsFor, 1);
});
