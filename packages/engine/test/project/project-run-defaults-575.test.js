// #575: the run's default test command covers every test command of the project (the root and one level
// below), and a command the person set for the project (its saved run defaults, the profile) always wins.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { runDefaultsWith } = require('../../domains/project/project-run-defaults');

function projectDir(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rd-575-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  for (const [name, content] of Object.entries(files)) {
    const full = path.join(dir, name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  return dir;
}

const REACT = JSON.stringify({ name: 'web', scripts: { test: 'vitest run' } });
const pythonAndReact = {
  'package.json': REACT,
  'pyproject.toml': '[project]\nname = "api"\n',
  'tests/test_app.py': 'def test_health():\n    assert True\n',
};

test('#575 a Python API with a React front end: the default test command runs pytest too, not only npm test', (t) => {
  const folder = projectDir(t, pythonAndReact);
  const out = runDefaultsWith({ project: { folder }, profile: null, defaultBranch: null });
  assert.match(out.test_command, /pytest/);
  assert.match(out.test_command, /npm test/);
});

test('#575 Go in backend/ and React in web/: the default test command is not empty and covers both', (t) => {
  const folder = projectDir(t, { 'backend/go.mod': 'module x\n', 'backend/x_test.go': 'package x\n', 'web/package.json': REACT });
  const out = runDefaultsWith({ project: { folder }, profile: null, defaultBranch: null });
  assert.match(out.test_command, /go test/);
  assert.match(out.test_command, /npm test/);
});

test('#575 PHP with a composer test script gets a default test command', (t) => {
  const folder = projectDir(t, { 'composer.json': JSON.stringify({ scripts: { test: 'phpunit' } }) });
  const out = runDefaultsWith({ project: { folder }, profile: null, defaultBranch: null });
  assert.equal(out.test_command, 'composer test');
});

test('#575 a project with one command keeps exactly that one', (t) => {
  const folder = projectDir(t, { 'package.json': REACT });
  const out = runDefaultsWith({ project: { folder }, profile: null, defaultBranch: null });
  assert.equal(out.test_command, 'npm test');
});

test('#575 this repository\'s own default test command stays npm test', () => {
  const folder = path.resolve(__dirname, '../../../..');
  const out = runDefaultsWith({ project: { folder }, profile: null, defaultBranch: 'main' });
  assert.equal(out.test_command, 'npm test');
});

test('#575 the command the person saved for the project wins over every detected one', (t) => {
  const folder = projectDir(t, pythonAndReact);
  const out = runDefaultsWith({ project: { folder, runDefaults: { test_command: 'make ci' } }, profile: null, defaultBranch: null });
  assert.equal(out.test_command, 'make ci');
});
