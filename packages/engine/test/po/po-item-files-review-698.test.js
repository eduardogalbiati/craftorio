// #698 review round: the reader of an issue's files shares the city's path rule (packages/shared/city-impact.js pathOf),
// a list item's continuation line never leads, and a local issue's Expected files are added to its body as it is when
// written (domains/po/po-item-files.js saveExpectedFiles).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathOf, expectedSection } = require('@craftorio/shared/city-impact');
const { expectedDocs, expectedEntries, parseExpectedFiles } = require('../../engine/expected-files');
const { saveExpectedFiles } = require('../../domains/po/po-item-files');
const { createLocalIssue, readLocalIssues, localSaveCommand } = require('../../domains/backlog/local-backlog');

const section = (...lines) => ['## Expected files', '', ...lines, '', '## Tasks', ''].join('\n');

test('#698 loose pathOf takes folders, patterns and root names; the strict one is unchanged', () => {
  assert.equal(pathOf('docs/', false, { loose: true }), 'docs/');
  assert.equal(pathOf('src/*.js', false, { loose: true }), 'src/*.js');
  assert.equal(pathOf('README.md,', false, { loose: true }), 'README.md');
  assert.equal(pathOf('e.g.', false, { loose: true }), null);
  assert.equal(pathOf('../', false, { loose: true }), null);
  assert.equal(pathOf('src/a.js:12:5', false, { loose: true }), 'src/a.js');
  assert.equal(pathOf('src/a.js#L12', false, { loose: true }), 'src/a.js');
  assert.equal(pathOf('docs/', false), null);
  assert.equal(pathOf('src/*.js', false), null);
  assert.equal(pathOf('README.md', false), null);
});

test('#698 a file:line:col mention and a markdown link are read like the city reads them', () => {
  assert.deepEqual(parseExpectedFiles(section('- src/a.js:12:5', '- [src/panel.js](https://example.com/o/r/blob/main/src/panel.js)')), ['src/a.js', 'src/panel.js']);
});

test('#698 an indented continuation line of an item never leads nor adds a bare word', () => {
  const text = section('- `src/a.js`: reads the cache', '  and the value `timeout` (see `docs/x.md`)', '- `src/b.js`');
  assert.deepEqual(parseExpectedFiles(text), ['src/a.js', 'docs/x.md', 'src/b.js']);
  assert.deepEqual(expectedEntries(text).filter((e) => e.lead).map((e) => e.path), ['src/a.js', 'src/b.js']);
  assert.deepEqual(expectedDocs(text), []);
});

test('#698 a line without a marker takes only what looks like a path', () => {
  assert.deepEqual(parseExpectedFiles(section('Mostly the `timeout` setting in `src/config.js`.')), ['src/config.js']);
});

test('#698 the city reads the forms\' `### Expected files` as the expected section, up to the next field', () => {
  assert.deepEqual(expectedSection('### Problem\n\nx\n\n### Expected files\n\nsrc/a.js\n\n### Alternatives\n\nsee `src/b.js`\n'), ['src/a.js']);
});

test('#698 a local issue gets its section added to its body as it is at the write', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'po-item-files-'));
  try {
    const issue = createLocalIssue(dir, 'p1', { title: 'Dull card', body: 'The card is dull.' });
    // the owner edits the issue while the Product Owner looks at the code
    await localSaveCommand({ dir, projectId: 'p1', number: issue.number, mode: 'replace', text: 'The card is dull and slow.' }).run();
    await saveExpectedFiles({ issue: { ...issue, local: true }, files: [{ path: 'src/card.js', isNew: false }], platform: 'github', repo: null, backlogDir: dir, projectId: 'p1' });
    const body = readLocalIssues(dir, 'p1').find((i) => i.number === issue.number).body;
    assert.match(body, /^The card is dull and slow\.\n\n## Expected files\n/);
    assert.deepEqual(parseExpectedFiles(body), ['src/card.js']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
