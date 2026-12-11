// #575: a Python project's test command uses `python3` where there is no `python` on the PATH, and keeps
// `python` where there is one. The PATH is the system boundary: each test points it at a folder holding
// only the fake interpreters it needs, and restores it after (the lookup follows the PATH of the call).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const suiteStep = () => require('../../engine/suite-step');

function tmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'suite-575-py-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return dir;
}

// a PATH holding only the given programs (posix: an executable script; Windows: .exe and .cmd files)
function pathWith(t, programs) {
  const bin = tmp(t);
  for (const name of programs) {
    for (const file of process.platform === 'win32' ? [`${name}.exe`, `${name}.cmd`] : [name]) {
      fs.writeFileSync(path.join(bin, file), process.platform === 'win32' ? '@echo off\r\n' : '#!/bin/sh\nexit 0\n');
      if (process.platform !== 'win32') fs.chmodSync(path.join(bin, file), 0o755);
    }
  }
  const saved = { PATH: process.env.PATH, Path: process.env.Path };
  t.after(() => {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  });
  process.env.PATH = bin;
  if (process.platform === 'win32') process.env.Path = bin;
  return bin;
}

function pythonProject(t) {
  const dir = tmp(t);
  fs.writeFileSync(path.join(dir, 'pyproject.toml'), '[project]\nname = "api"\n');
  fs.mkdirSync(path.join(dir, 'tests'));
  fs.writeFileSync(path.join(dir, 'tests', 'test_app.py'), 'def test_ok():\n    assert True\n');
  return dir;
}

test('#575 only python3 on the PATH -> python3 -m pytest', (t) => {
  const { detectTestCommand } = suiteStep();
  const dir = pythonProject(t);
  pathWith(t, ['python3']);
  assert.equal(detectTestCommand(dir), 'python3 -m pytest');
});

test('#575 python on the PATH -> python -m pytest, as today', (t) => {
  const { detectTestCommand } = suiteStep();
  const dir = pythonProject(t);
  pathWith(t, ['python', 'python3']);
  assert.equal(detectTestCommand(dir), 'python -m pytest');
});
