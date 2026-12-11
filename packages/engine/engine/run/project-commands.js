// @ts-check
// #610 The install and build commands a project's files say, for a probe given none (the copy step,
// domains/probe/probe-steps.js, through the run's runThrowawayCopyCommands, throwaway-copy.js), from the same sources
// the app installs with:
// - projectCommands(folder) → { install_command, build_command }, '' when nothing says: Node's from its lockfile's
//   package manager (deps-cache.js MANAGERS: `npm ci`, `pnpm install --frozen-lockfile`...; `npm install` for a
//   package.json with dependencies and no lockfile) and its `build` script; Python's .venv (python-deps.js
//   pythonInstallCommand, the one the suite then uses); Rust's `cargo fetch` / `cargo build`; Go's `go mod download` /
//   `go build ./...`. Several languages at the root: joined with `&&`. Only the root is read.

'use strict';

const fs = require('fs');
const path = require('path');
const { MANAGERS } = require('../deps-cache');
const { pythonInstallCommand } = require('../python-deps');

const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };

/**
 * @param {string} folder
 * @returns {{ install_command: string, build_command: string }}
 */
function projectCommands(folder) {
  const has = (f) => fs.existsSync(path.join(folder, f));
  const install = [];
  const build = [];
  const pkg = has('package.json') ? readJson(path.join(folder, 'package.json')) || {} : null;
  if (pkg) {
    const m = MANAGERS.find((x) => has(x.lockfile));
    if (m) install.push([m.manager, ...m.args].join(' '));
    else if (Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length) install.push('npm install --no-audit --no-fund');
    if (pkg.scripts?.build) build.push(`${m?.manager || 'npm'} run build`);
  }
  const python = pythonInstallCommand(folder);
  if (python) install.push(python);
  if (has('Cargo.toml')) { install.push('cargo fetch'); build.push('cargo build'); }
  if (has('go.mod')) { install.push('go mod download'); build.push('go build ./...'); }
  return { install_command: install.join(' && '), build_command: build.join(' && ') };
}

module.exports = {
  projectCommands,
};
