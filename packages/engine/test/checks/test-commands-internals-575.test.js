// #575 internals: the joined test command, the Python virtual environment of a checkout (python-deps.js, with a
// stubbed `run`, never pip), the suite's .venv variables, a files round split per folder and a Python import error
// of the project's own module (not a missing dependency).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { joinTestCommands, detectTestCommands, splitTestCommands } = require('../../engine/test-commands');
const { ensurePythonDeps, pythonFolders, venvEnv } = require('../../engine/python-deps');
const { detectedEntries, missingPythonDeps, runEach } = require('../../engine/suite-commands');
const { runSuite, isFullSuiteCommand } = require('../../engine/suite-step');

function projectDir(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-575-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  for (const [name, content] of Object.entries(files)) {
    const full = path.join(dir, name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  return dir;
}

const REACT = JSON.stringify({ scripts: { test: 'vitest run' } });
const bin = process.platform === 'win32' ? 'Scripts' : 'bin';
const exe = process.platform === 'win32' ? 'python.exe' : 'python';

test('#575 joinTestCommands: root entries as they are, a subfolder\'s in parentheses with its cd', () => {
  assert.equal(joinTestCommands([{ folder: '.', command: 'npm test' }]), 'npm test');
  assert.equal(joinTestCommands([{ folder: 'backend', command: 'go test ./...' }, { folder: 'web', command: 'npm test' }]), '(cd backend && go test ./...) && (cd web && npm test)');
  assert.equal(joinTestCommands([]), '');
});

test('#575 the joined default is recognized as the detected set; a typed command and a single root command are not', (t) => {
  const dir = projectDir(t, { 'backend/go.mod': 'module x\n', 'web/package.json': REACT });
  assert.equal(detectedEntries('(cd backend && go test ./...) && (cd web && npm test)', dir).length, 2);
  assert.equal(detectedEntries('', dir).length, 2);
  assert.equal(detectedEntries('make ci', dir), null);
  assert.equal(detectedEntries('', projectDir(t, { 'package.json': REACT })), null);
  assert.equal(isFullSuiteCommand('composer test'), true);
  assert.equal(isFullSuiteCommand('bundle exec rspec'), true);
});

test('#575 a pyproject.toml next to a React app without a Python test file is not a pytest suite', (t) => {
  const dir = projectDir(t, { 'package.json': REACT, 'pyproject.toml': '[tool.black]\n' });
  assert.deepEqual(detectTestCommands(dir).map((e) => e.command), ['npm test']);
});

test('#575 a files round gives each folder its own files; a folder left with none does not run', async (t) => {
  const cwd = projectDir(t, { 'backend/go.mod': 'module x\n', 'web/package.json': REACT });
  const runDir = projectDir(t, {});
  const calls = [];
  const run = async (args) => { calls.push({ command: args.command, cwd: path.resolve(args.cwd) }); return { code: 0, timedOut: false, error: null }; };
  const out = await runSuite({ command: '', cwd, runDir, round: 1, run, files: ['web/src/a.test.js'] });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cwd, path.resolve(cwd, 'web'));
  assert.match(calls[0].command, /a\.test\.js/);
  assert.deepEqual(out.commands.map((c) => c.folder), ['web']);
  assert.equal(out.status, 'pass');
});

test('#575 an import error of the project\'s own module is not a missing dependency', (t) => {
  const cwd = projectDir(t, { 'app/__init__.py': '' });
  assert.equal(missingPythonDeps('python -m pytest', "ModuleNotFoundError: No module named 'app.models'", 2, cwd), null);
  assert.equal(missingPythonDeps('npm test', "No module named 'fastapi'", 1, cwd), null);
  assert.match(missingPythonDeps('python3 -m pytest', "No module named 'fastapi'", 2, cwd).reason, /not installed/);
});

test('#575 ensurePythonDeps: creates .venv, installs the requirements and pytest, then reuses it until they change', async (t) => {
  const dir = projectDir(t, { 'requirements.txt': 'fastapi\n' });
  const calls = [];
  const run = async (cmd, args) => {
    calls.push([path.basename(cmd), ...args].join(' '));
    if (args.includes('venv')) { fs.mkdirSync(path.join(dir, '.venv', bin), { recursive: true }); fs.writeFileSync(path.join(dir, '.venv', bin, exe), ''); }
    return { code: 0, output: '' };
  };
  const excluded = [];
  const r = await ensurePythonDeps({ workDir: dir, run, exclude: (n) => excluded.push(n) });
  assert.equal(r.status, 'local');
  assert.equal(r.manager, 'pip');
  assert.equal(calls.length, 2);
  assert.match(calls[0], /-m venv \.venv$/);
  assert.match(calls[1], /-m pip install .*-r requirements\.txt pytest$/);
  assert.deepEqual(excluded, ['.venv']);
  const again = await ensurePythonDeps({ workDir: dir, run });
  assert.equal(again.status, 'linked');
  assert.equal(calls.length, 2);
});

test('#575 ensurePythonDeps: a failed install says why, and is not retried until the files change', async (t) => {
  const dir = projectDir(t, { 'api/pyproject.toml': '[project]\nname = "api"\n' });
  assert.deepEqual(pythonFolders(dir), ['api']);
  let n = 0;
  const run = async () => { n += 1; return { code: 1, output: 'ERROR: No matching distribution found for fastapi' }; };
  const r = await ensurePythonDeps({ workDir: dir, run });
  assert.equal(r.status, 'failed');
  assert.match(r.reason, /venv/);
  assert.equal(r.lockfile, 'api/pyproject.toml');
  const again = await ensurePythonDeps({ workDir: dir, run, previous: r });
  assert.equal(again, r);
  assert.equal(n, 1);
  assert.equal(await ensurePythonDeps({ workDir: projectDir(t, { 'package.json': REACT }), run }), null);
});

test('#575 venvEnv: a .venv whose pip install failed (no stamp) is not used: pytest is not in it', (t) => {
  const dir = projectDir(t, { [`.venv/${bin}/${exe}`]: '' });
  assert.deepEqual(venvEnv(dir, { PATH: '/usr/bin' }), {});
});

test('#575 `python -m pytest` with no pytest installed ("No module named pytest", no quotes) is a missing dependency', (t) => {
  const cwd = projectDir(t, {});
  const out = missingPythonDeps('python -m pytest', '/x/.venv/bin/python: No module named pytest', 1, cwd);
  assert.equal(out.status, 'blocked');
  assert.equal(out.failure_kind, 'environment');
  assert.match(out.reason, /No module named 'pytest'/);
});

test('#575 joinTestCommands quotes a folder with a space; splitTestCommands reads the line back', () => {
  const entries = [{ folder: 'my api', command: 'python -m pytest' }, { folder: 'web', command: 'npm test' }];
  const line = joinTestCommands(entries);
  assert.equal(line, '(cd "my api" && python -m pytest) && (cd web && npm test)');
  assert.deepEqual(splitTestCommands(line), entries);
  assert.equal(splitTestCommands('npm test && python -m pytest'), null);
  assert.equal(splitTestCommands('make ci'), null);
});

test('#575 a joined line the person kept (a subset of the default) runs only its own parts', (t) => {
  const dir = projectDir(t, { 'api/pyproject.toml': '[project]\nname = "api"\n', 'api/tests/test_a.py': '', 'web/package.json': REACT });
  assert.deepEqual(detectedEntries('(cd web && npm test)', dir), [{ folder: 'web', command: 'npm test' }]);
  // a joined line naming a folder that is not found any more: its own parts, each in its folder
  assert.deepEqual(detectedEntries('(cd gone && go test ./...) && (cd web && npm test)', dir), [{ folder: 'gone', command: 'go test ./...' }, { folder: 'web', command: 'npm test' }]);
});

test('#575 runEach: each folder gets its changed files without the prefix, its own base logs and base cache', async () => {
  const seen = [];
  const stub = async (a) => { seen.push(a); return { status: 'pass', command: a.command, log: `logs/${a.logName}.log`, failures: [] }; };
  const entries = [{ folder: 'backend', command: 'go test ./...' }, { folder: 'web', command: 'npm test' }];
  await runEach(entries, { cwd: '/repo', round: 2, changedFiles: () => ['backend/main.go', 'web/src/App.jsx', 'README.md'], baseCacheDir: '/cache' }, stub);
  assert.deepEqual(seen.map((a) => a.changedFiles()), [['main.go'], ['src/App.jsx']]);
  assert.deepEqual(seen.map((a) => a.baseLogStem), ['suite-2-1', 'suite-2-2']);
  assert.deepEqual(seen.map((a) => a.baseCacheDir), [path.join('/cache', 'backend'), path.join('/cache', 'web')]);
});

test('#575 venvEnv: a checkout with a .venv puts its bin folder first on the PATH; none without one', (t) => {
  const dir = projectDir(t, { [`.venv/${bin}/${exe}`]: '', '.venv/.craftorio.json': '{}' });
  const env = venvEnv(dir, { PATH: '/usr/bin' });
  assert.equal(env.VIRTUAL_ENV, path.join(dir, '.venv'));
  assert.equal(env.PATH, `${path.join(dir, '.venv', bin)}${path.delimiter}/usr/bin`);
  assert.deepEqual(venvEnv(projectDir(t, {}), { PATH: '/usr/bin' }), {});
});
