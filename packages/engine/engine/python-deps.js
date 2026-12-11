// @ts-check
// #575: a Python project's dependencies, installed in each checkout's own virtual environment (`.venv`), so the
// suite's pytest finds them in the run's worktree and in its base's. Not cached across runs (deps-cache.js caches
// Node's): installed once per checkout and per content of what it installs from (the stamp `.venv/.craftorio.json`).
// - pythonFolders(dir) → the folders (relative, '.' for the root) holding a Python project: the root, else its
//   subfolders one level down (dot folders, node_modules and vendor aside), as the test commands are found.
// - ensurePythonDeps({ workDir, run, env, passthrough, signal, previous, log, exclude }) → null (no Python project), or
//   { status: linked (installed already) | local (installed now) | failed, manager: 'pip', lockfile, key, reason }:
//   `<python> -m venv .venv`, then its pip installs the requirements files (requirements.txt and the dev / test
//   ones), else the project itself (`-e .`, a pyproject.toml or setup.py), and pytest. `.venv` goes into the
//   repository's exclude file (`exclude(name)`: deps-cache.js excludeDepsLink). A subfolder's result names its
//   folder. A `previous` failed result of the same files is returned as it is: not retried before every step.
// - pythonInstallCommand(dir) (#610): that install as one command line for the probe's install step, '' with none.
// - venvEnv(cwd, env) → the variables a suite run in `cwd` gets when it has a .venv whose install finished (the
//   stamp): VIRTUAL_ENV and its bin (Scripts on Windows) folder first on the PATH; {} without one.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { projectSubfolders } = require('./project-folders');
const { pythonProgram, PYTHON_PROJECT_FILES } = require('./test-commands');

const VENV = '.venv';
const STAMP = '.craftorio.json';
const REQUIREMENTS = ['requirements.txt', 'requirements-dev.txt', 'requirements-test.txt', 'requirements-tests.txt', 'dev-requirements.txt', 'test-requirements.txt'];
const PROJECT_FILES = ['pyproject.toml', 'setup.py'];

const has = (dir, f) => { try { return fs.existsSync(path.join(dir, f)); } catch { return false; } };
const venvBin = (dir) => path.join(dir, VENV, process.platform === 'win32' ? 'Scripts' : 'bin');
const venvPython = (dir) => path.join(venvBin(dir), process.platform === 'win32' ? 'python.exe' : 'python');
const isPythonFolder = (dir) => PYTHON_PROJECT_FILES.some((f) => has(dir, f));
const lastLines = (s) => String(s || '').trim().split(/\r?\n/).slice(-3).join(' | ').slice(0, 300);

function pythonFolders(dir) {
  if (!dir || !fs.existsSync(dir)) return [];
  if (isPythonFolder(dir)) return ['.'];
  return projectSubfolders(dir, isPythonFolder);
}

// what pip installs in `dir` → { files, args, key } or null (nothing pip can install from)
function installPlan(dir) {
  const files = REQUIREMENTS.filter((f) => has(dir, f));
  const project = files.length ? [] : PROJECT_FILES.filter((f) => has(dir, f));
  if (!files.length && !project.length) return null;
  const hash = crypto.createHash('sha256');
  for (const f of [...files, ...project]) { try { hash.update(f).update(fs.readFileSync(path.join(dir, f))); } catch { /* unreadable: pip says */ } }
  const args = files.length ? files.flatMap((f) => ['-r', f]) : ['-e', '.'];
  return { files: [...files, ...project], args: ['-m', 'pip', 'install', '--disable-pip-version-check', ...args, 'pytest'], key: hash.digest('hex') };
}

async function ensureOne(dir, { run, env, passthrough, signal, log }) {
  const plan = installPlan(dir);
  if (!plan) return null;
  const base = { manager: 'pip', lockfile: plan.files.join(', '), key: plan.key };
  const stampFile = path.join(dir, VENV, STAMP);
  let stamp = null;
  try { stamp = JSON.parse(fs.readFileSync(stampFile, 'utf8')); } catch { /* not installed yet */ }
  if (stamp?.key === plan.key && fs.existsSync(venvPython(dir))) return { status: 'linked', ...base };
  const opts = { cwd: dir, env, passthrough, signal };
  const t0 = Date.now();
  if (!fs.existsSync(venvPython(dir))) {
    const python = pythonProgram();
    log('info', `python dependencies: creating ${VENV} in ${dir} (${python} -m venv)`);
    const v = await run(python, ['-m', 'venv', VENV], opts);
    if (v.code !== 0) return { status: 'failed', ...base, reason: `\`${python} -m venv ${VENV}\` ${v.timedOut ? 'timed out' : `exited ${v.code}`}: ${lastLines(v.output)}` };
  }
  log('info', `python dependencies: installing ${base.lockfile} in ${VENV}`);
  const p = await run(venvPython(dir), plan.args, opts);
  if (p.code !== 0) return { status: 'failed', ...base, reason: `pip install ${p.timedOut ? 'timed out' : `exited ${p.code}`}: ${lastLines(p.output)}` };
  try { fs.writeFileSync(stampFile, JSON.stringify({ key: plan.key, installed_at: new Date().toISOString() })); } catch { /* reinstalled next time */ }
  return { status: 'local', ...base, seconds: (Date.now() - t0) / 1000 };
}

/** @typedef {{ status: string, manager: string, lockfile: string, key: string, reason?: string, seconds?: number }} PythonDeps */

/**
 * @param {{ workDir: string, run: Function, env?: object, passthrough?: string[], signal?: AbortSignal,
 *   previous?: PythonDeps | null, log?: (level: string, text: string) => void, exclude?: (name: string) => void }} opts
 * @returns {Promise<PythonDeps | null>}
 */
async function ensurePythonDeps({ workDir, run, env, passthrough = [], signal, previous = null, log = () => {}, exclude = () => {} }) {
  const folders = pythonFolders(workDir);
  // the same files already failed to install: not retried before each step until they change
  const key = folders.map((f) => installPlan(path.join(workDir, f))?.key).filter(Boolean).join('+');
  if (key && previous?.status === 'failed' && previous.key === key) return previous;
  /** @type {PythonDeps[]} */
  const results = [];
  for (const folder of folders) {
    const r = await ensureOne(path.join(workDir, folder), { run, env, passthrough, signal, log });
    if (r) results.push(folder === '.' ? r : { ...r, lockfile: r.lockfile.split(', ').map((f) => `${folder}/${f}`).join(', ') });
  }
  if (!results.length) return null;
  exclude(VENV);
  const failed = results.filter((r) => r.status === 'failed');
  return {
    status: failed.length ? 'failed' : results.some((r) => r.status === 'local') ? 'local' : 'linked',
    manager: 'pip',
    lockfile: results.map((r) => r.lockfile).join(', '),
    key: results.map((r) => r.key).join('+'),
    ...(failed.length ? { reason: failed.map((r) => r.reason).join('; ') } : {}),
    ...(!failed.length && results.some((r) => r.status === 'local') ? { reason: `Python virtual environments are not cached: installed in the checkout's ${VENV}` } : {}),
  };
}

// #610: ensureOne's install as one command line run from `dir` (the probe's install step): the .venv, pip's install
// and the stamp venvEnv reads, so the suite run in that folder uses it; '' with nothing pip can install from
function pythonInstallCommand(dir, { platform = process.platform, env = process.env } = {}) {
  const plan = installPlan(dir);
  if (!plan) return '';
  const venvPy = platform === 'win32' ? `${VENV}\\Scripts\\python.exe` : `${VENV}/bin/python`;
  const stamp = `import json; json.dump({'key': '${plan.key}'}, open('${VENV}/${STAMP}', 'w'))`;
  return `${pythonProgram(env)} -m venv ${VENV} && ${venvPy} ${plan.args.join(' ')} && ${venvPy} -c "${stamp}"`;
}

// a .venv whose install finished (its stamp written): one left half-made by a failed pip install has no pytest
function venvEnv(cwd, env = {}) {
  if (!cwd || !fs.existsSync(venvPython(cwd)) || !fs.existsSync(path.join(cwd, VENV, STAMP))) return {};
  const key = Object.keys(env).find((k) => /^path$/i.test(k)) || 'PATH';
  const rest = env[key] ? `${path.delimiter}${env[key]}` : '';
  return { VIRTUAL_ENV: path.join(cwd, VENV), [key]: `${venvBin(cwd)}${rest}` };
}

// The agents' guide lines of a deps-cache result with Python (checkout.js): a Python-only folder's (manager pip),
// else Node's (`nodeLines` of the result without `python`) followed by the .venv's
function pythonDepsLines(w, nodeLines) {
  if (w.manager !== 'pip') return [...nodeLines({ ...w, python: undefined }), ...pythonDepsLines(w.python, nodeLines)];
  if (w.status === 'failed') return [`- Python dependencies (${w.lockfile}) could not be installed in the checkout's \`${VENV}\` (${w.reason || 'failed'}): install them yourself in a \`${VENV}\` of the project's folder when they are missing.`];
  return [`- Python dependencies (${w.lockfile}) are installed in the checkout's own \`${VENV}\` (the project's folder): use its Python (\`${VENV}/bin/python\`, \`${VENV}\\Scripts\\python.exe\` on Windows) to run and install; never install them outside it.`];
}

module.exports = {
  ensurePythonDeps,
  pythonDepsLines,
  pythonFolders,
  pythonInstallCommand,
  venvEnv,
};
