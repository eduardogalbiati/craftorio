// #575: every test command of a project is found and run. detectTestCommands(dir) reads the root and one
// level below and returns [{ folder, command }] (folder relative to dir, '.' for the root); runSuite
// with no command runs each one in its folder (a stubbed `run`, never a real process), one red makes the
// round red and the result lists the commands that ran (`commands: [{ folder, command, status }]`,
// the message names them). More kinds: composer/PHPUnit, RSpec/minitest, a Makefile's `test` target.
// The suite's environment carries CI=true so a runner in watch mode ends.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const suiteStep = () => require('../../engine/suite-step');

function tmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'suite-575-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return dir;
}

// files: { 'relative/path': content }; a key ending in '/' makes an empty folder
function projectDir(t, files) {
  const dir = tmp(t);
  for (const [name, content] of Object.entries(files)) {
    const full = path.join(dir, name);
    if (name.endsWith('/')) { fs.mkdirSync(full, { recursive: true }); continue; }
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  return dir;
}

const folderOf = (f) => (!f || f === '.' || f === './' ? '.' : String(f).split('\\').join('/').replace(/^\.\//, '').replace(/\/$/, ''));
// 'folder: command' strings, sorted, so a test compares primitives
const listed = (entries) => entries.map((e) => `${folderOf(e.folder)}: ${e.command}`).sort();

const REACT = { 'package.json': JSON.stringify({ name: 'web', scripts: { test: 'vitest run' } }) };
const pythonAndReact = () => ({
  ...REACT,
  'pyproject.toml': '[project]\nname = "api"\ndependencies = ["fastapi"]\n',
  'tests/test_app.py': 'def test_health():\n    assert True\n',
});
const goAndReactInSubfolders = () => ({
  'README.md': '# app\n',
  'backend/go.mod': 'module example.com/api\n\ngo 1.22\n',
  'backend/main_test.go': 'package main\n',
  'web/package.json': REACT['package.json'],
});

// ---------------------------------------------------------------------------
// detectTestCommands: the root and one level below
// ---------------------------------------------------------------------------

test('#575 a Python API with a React front end in the same folder gives both npm test and pytest, at the root', (t) => {
  const { detectTestCommands } = suiteStep();
  const dir = projectDir(t, pythonAndReact());
  const found = listed(detectTestCommands(dir));
  assert.equal(found.length, 2);
  assert.equal(found.includes('.: npm test'), true);
  assert.equal(found.some((s) => /^\.: python3? -m pytest$/.test(s)), true, found.join(' | '));
});

test('#575 Go in backend/ and React in web/ (nothing at the root) gives a command in each subfolder', (t) => {
  const { detectTestCommands } = suiteStep();
  const dir = projectDir(t, goAndReactInSubfolders());
  assert.deepEqual(listed(detectTestCommands(dir)), ['backend: go test ./...', 'web: npm test']);
});

test('#575 a project with one command at the root gives exactly that one, as today', (t) => {
  const { detectTestCommands, detectTestCommand } = suiteStep();
  const dir = projectDir(t, { ...REACT, 'src/App.jsx': 'export default 1;\n' });
  assert.deepEqual(listed(detectTestCommands(dir)), ['.: npm test']);
  assert.equal(detectTestCommand(dir), 'npm test');
});

test('#575 only one level below the root is read, and dependency folders are not projects', (t) => {
  const { detectTestCommands } = suiteStep();
  const dir = projectDir(t, {
    ...REACT,
    'node_modules/some-lib/package.json': JSON.stringify({ scripts: { test: 'mocha' } }),
    'node_modules/package.json': JSON.stringify({ scripts: { test: 'mocha' } }),
    'vendor/composer.json': JSON.stringify({ scripts: { test: 'phpunit' } }),
    'services/api/go.mod': 'module x\n',
  });
  assert.deepEqual(listed(detectTestCommands(dir)), ['.: npm test']);
});

test('#575 an empty folder, or none, gives no command', (t) => {
  const { detectTestCommands } = suiteStep();
  assert.deepEqual(detectTestCommands(tmp(t)), []);
  assert.deepEqual(detectTestCommands(path.join(tmp(t), 'missing')), []);
});

test('#575 this repository\'s own command does not change: npm test at the root, nothing else', () => {
  const { detectTestCommands, detectTestCommand } = suiteStep();
  const repo = path.resolve(__dirname, '../../../..');
  assert.equal(fs.existsSync(path.join(repo, 'packages', 'engine', 'package.json')), true);
  assert.equal(detectTestCommand(repo), 'npm test');
  assert.deepEqual(listed(detectTestCommands(repo)), ['.: npm test']);
});

// ---------------------------------------------------------------------------
// More kinds
// ---------------------------------------------------------------------------

test('#575 PHP: composer.json with a test script -> composer test', (t) => {
  const { detectTestCommands, detectTestCommand } = suiteStep();
  const dir = projectDir(t, { 'composer.json': JSON.stringify({ name: 'acme/app', scripts: { test: 'phpunit' } }) });
  assert.equal(detectTestCommand(dir), 'composer test');
  assert.deepEqual(listed(detectTestCommands(dir)), ['.: composer test']);
});

test('#575 PHP: composer.json with no test script but a PHPUnit configuration -> PHPUnit', (t) => {
  const { detectTestCommand } = suiteStep();
  const dir = projectDir(t, {
    'composer.json': JSON.stringify({ name: 'acme/app', 'require-dev': { 'phpunit/phpunit': '^10' } }),
    'phpunit.xml.dist': '<phpunit/>\n',
    'tests/ExampleTest.php': '<?php\n',
  });
  assert.match(String(detectTestCommand(dir)), /phpunit/i);
});

test('#575 Ruby: a Gemfile with RSpec (.rspec, spec/) -> rspec', (t) => {
  const { detectTestCommand } = suiteStep();
  const dir = projectDir(t, {
    Gemfile: "source 'https://rubygems.org'\ngem 'rspec'\n",
    '.rspec': '--require spec_helper\n',
    'spec/app_spec.rb': "describe 'app' do\nend\n",
  });
  assert.match(String(detectTestCommand(dir)), /\brspec\b/);
});

test('#575 Ruby: a Gemfile with minitest (test/, a Rakefile) -> its test task', (t) => {
  const { detectTestCommand } = suiteStep();
  const dir = projectDir(t, {
    Gemfile: "source 'https://rubygems.org'\ngem 'minitest'\ngem 'rake'\n",
    Rakefile: "require 'rake/testtask'\nRake::TestTask.new(:test)\n",
    'test/app_test.rb': "require 'minitest/autorun'\n",
  });
  assert.match(String(detectTestCommand(dir)), /\b(rake|rails) test\b|minitest/);
});

test('#575 a Makefile with a test target -> make test; without one -> no command', (t) => {
  const { detectTestCommand } = suiteStep();
  const withTarget = projectDir(t, { Makefile: 'build:\n\tcc -o app main.c\n\ntest: build\n\t./run-tests.sh\n' });
  assert.equal(detectTestCommand(withTarget), 'make test');
  const without = projectDir(t, { Makefile: 'build:\n\tcc -o app main.c\n' });
  assert.equal(detectTestCommand(without), null);
});

// ---------------------------------------------------------------------------
// runSuite with no command: each command in its folder, one red makes the round red
// ---------------------------------------------------------------------------

function recorder(behave) {
  const calls = [];
  const run = async (args) => {
    calls.push({ command: String(args.command), cwd: path.resolve(String(args.cwd)) });
    const r = behave(args) || {};
    if (r.text && args.logFile) fs.appendFileSync(args.logFile, r.text);
    return { code: r.code ?? 0, timedOut: false, error: null };
  };
  return { run, calls };
}

test('#575 runSuite with no command runs Go in backend/ and npm test in web/, each in its folder; all green -> pass', async (t) => {
  const { runSuite } = suiteStep();
  const cwd = projectDir(t, goAndReactInSubfolders());
  const runDir = tmp(t);
  const { run, calls } = recorder(({ command }) => ({ code: 0, text: /go test/.test(command) ? 'ok  \texample.com/api\t0.01s\n' : 'ℹ pass 3\nℹ fail 0\n' }));
  const out = await runSuite({ command: '', cwd, runDir, round: 1, run });
  const go = calls.find((c) => /go test/.test(c.command));
  const npm = calls.find((c) => /npm test/.test(c.command));
  assert.equal(Boolean(go), true, calls.map((c) => c.command).join(' | '));
  assert.equal(Boolean(npm), true, calls.map((c) => c.command).join(' | '));
  assert.equal(go.cwd, path.resolve(cwd, 'backend'));
  assert.equal(npm.cwd, path.resolve(cwd, 'web'));
  assert.equal(out.status, 'pass');
});

test('#575 runSuite: the Python tests fail and the React ones pass -> the round is red, and the result says which ran', async (t) => {
  const { runSuite } = suiteStep();
  const cwd = projectDir(t, pythonAndReact());
  const runDir = tmp(t);
  const { run, calls } = recorder(({ command }) => (/pytest/.test(command)
    ? { code: 1, text: 'FAILED tests/test_app.py::test_health - AssertionError: assert 500 == 200\n1 failed in 0.05s\n' }
    : { code: 0, text: 'ℹ pass 4\nℹ fail 0\n' }));
  const out = await runSuite({ command: '', cwd, runDir, round: 1, run });
  assert.equal(calls.some((c) => /pytest/.test(c.command)), true, calls.map((c) => c.command).join(' | '));
  assert.equal(calls.some((c) => /npm test/.test(c.command)), true, calls.map((c) => c.command).join(' | '));
  assert.equal(out.status, 'fail');
  assert.equal(out.failures.some((f) => f.test === 'test_health'), true);
  assert.equal(Array.isArray(out.commands), true);
  const ran = out.commands.map((c) => `${folderOf(c.folder)}: ${/pytest/.test(c.command) ? 'pytest' : c.command} = ${c.status}`).sort();
  assert.deepEqual(ran, ['.: npm test = pass', '.: pytest = fail']);
  assert.match(out.message, /pytest/);
  assert.match(out.message, /npm test/);
});

test('#575 runSuite: a command the person typed wins over every detected one', async (t) => {
  const { runSuite } = suiteStep();
  const cwd = projectDir(t, pythonAndReact());
  const runDir = tmp(t);
  const { run, calls } = recorder(() => ({ code: 0, text: 'ok\n' }));
  const out = await runSuite({ command: 'make check', cwd, runDir, round: 1, run });
  const main = calls.filter((c) => !/pip|venv/.test(c.command));
  assert.equal(main.length, 1, main.map((c) => c.command).join(' | '));
  assert.match(main[0].command, /^make check/);
  assert.equal(out.status, 'pass');
});

test('#575 runSuite: the joined default line runs each of its commands in its own folder', async (t) => {
  const { runSuite, joinTestCommands, detectTestCommands } = suiteStep();
  const cwd = projectDir(t, goAndReactInSubfolders());
  const runDir = tmp(t);
  const line = joinTestCommands(detectTestCommands(cwd));
  const { run, calls } = recorder(({ command }) => ({ code: 0, text: /go test/.test(command) ? 'ok  \texample.com/api\t0.01s\n' : 'ℹ pass 3\nℹ fail 0\n' }));
  const out = await runSuite({ command: line, cwd, runDir, round: 1, run });
  assert.deepEqual(calls.map((c) => path.relative(cwd, c.cwd).split(path.sep).join('/')).sort(), ['backend', 'web']);
  assert.equal(calls.some((c) => /&&/.test(c.command)), false, calls.map((c) => c.command).join(' | '));
  assert.deepEqual(out.commands.map((c) => folderOf(c.folder)).sort(), ['backend', 'web']);
  assert.equal(out.status, 'pass');
});

test('#575 runSuite: a part of the joined default the person kept runs only that part', async (t) => {
  const { runSuite } = suiteStep();
  const cwd = projectDir(t, goAndReactInSubfolders());
  const runDir = tmp(t);
  const { run, calls } = recorder(() => ({ code: 0, text: 'ℹ pass 3\nℹ fail 0\n' }));
  const out = await runSuite({ command: '(cd web && npm test)', cwd, runDir, round: 1, run });
  assert.equal(calls.some((c) => /go test/.test(c.command)), false, calls.map((c) => c.command).join(' | '));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cwd, path.resolve(cwd, 'web'));
  assert.match(calls[0].command, /npm test/);
  assert.deepEqual((out.commands || [{ folder: 'web' }]).map((c) => folderOf(c.folder)), ['web']);
  assert.equal(out.status, 'pass');
});

test('#575 runSuite: a project with one command runs it once at the root, as today', async (t) => {
  const { runSuite } = suiteStep();
  const cwd = projectDir(t, REACT);
  const runDir = tmp(t);
  const { run, calls } = recorder(() => ({ code: 0, text: 'ℹ pass 2\nℹ fail 0\n' }));
  const out = await runSuite({ command: '', cwd, runDir, round: 1, run });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cwd, path.resolve(cwd));
  assert.match(out.command, /^npm test/);
  assert.equal(out.status, 'pass');
});

test('#575 runSuite: Python dependencies that are not installed make the round say so, not fail with an import error', async (t) => {
  const { runSuite } = suiteStep();
  const cwd = projectDir(t, {
    'pyproject.toml': '[project]\nname = "api"\ndependencies = ["fastapi"]\n',
    'tests/test_app.py': 'import fastapi\n\ndef test_health():\n    assert True\n',
  });
  const runDir = tmp(t);
  // an install attempt (pip, a virtual environment) fails offline; the tests hit the missing module
  const { run } = recorder(({ command }) => (/\bpip\b|venv|\buv\b|poetry/.test(command)
    ? { code: 1, text: 'ERROR: Could not find a version that satisfies the requirement fastapi\n' }
    : { code: 2, text: "ERROR tests/test_app.py - ModuleNotFoundError: No module named 'fastapi'\nE   ModuleNotFoundError: No module named 'fastapi'\n1 error in 0.10s\n" }));
  const out = await runSuite({ command: '', cwd, runDir, round: 1, run });
  assert.notEqual(out.status, 'fail');
  assert.match(`${out.reason || ''} ${out.message || ''}`, /dependenc|not installed/i);
});

// ---------------------------------------------------------------------------
// Watch mode
// ---------------------------------------------------------------------------

test('#575 the suite\'s environment sets CI=true, so a runner that would watch for changes ends', (t) => {
  const { suiteEnv } = suiteStep();
  const dir = tmp(t);
  const { env } = suiteEnv({ PATH: process.env.PATH || '' }, { locksDir: path.join(dir, 'locks'), testWorkers: null, tmpDir: path.join(dir, 'tmp') });
  assert.equal(env.CI, 'true');
});

test('#575 runSuite hands CI=true to the command it runs', async (t) => {
  const { runSuite } = suiteStep();
  const cwd = projectDir(t, REACT);
  const runDir = tmp(t);
  let ci = null;
  const run = async ({ env }) => { ci = env?.CI ?? null; return { code: 0, timedOut: false, error: null }; };
  await runSuite({ command: 'npm test', cwd, runDir, round: 1, run, env: { PATH: process.env.PATH || '' } });
  assert.equal(ci, 'true');
});
