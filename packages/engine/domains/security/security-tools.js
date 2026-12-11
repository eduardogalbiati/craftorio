// @ts-check
// The Security tab's tools (#153, phase 1 #154): the registry (`TOOLS`: id, name, category, phase, the CLI
// each one needs) and which of them apply to a project (`detect` reads the project's folder for lock files,
// a Dockerfile, CI workflows, an Electron dependency; `toolsFor` turns that into a row per tool with what
// suggested it; `rowOf` adds its state from what the service knows of it). Phase 1 tools run (npm audit, OSV-Scanner, gitleaks on the whole history, the platform's
// alerts), and so do phase 2's (#155): Semgrep (code in any language), Trivy (a Dockerfile or infrastructure as
// code: *.tf, a docker-compose/compose file), zizmor and actionlint (.github/workflows), Electronegativity (an
// `electron` dependency). The tools of phase 3 (#156) are listed as `soon` and never run. Nothing here
// starts a process: the runners are security-run.js.

'use strict';

const fs = require('fs');
const path = require('path');
const Platforms = require('@craftorio/shared/platforms');
const FindingState = require('@craftorio/shared/security-finding-state');

// the platform whose alerts are read today (Dependabot, code scanning, secret scanning): GitHub, the first adapter
const ALERTS_PLATFORM = Platforms.PLATFORMS[0];

/** @typedef {{ id: string, name: string, category: string, phase: number, cli: string | null }} Tool */

/** @type {Tool[]} */
const TOOLS = [
  { id: 'npm-audit', name: 'npm audit', category: 'dependencies', phase: 1, cli: 'npm' },
  { id: 'osv-scanner', name: 'OSV-Scanner', category: 'dependencies', phase: 1, cli: 'osv-scanner' },
  { id: 'gitleaks', name: 'gitleaks', category: 'secrets', phase: 1, cli: 'gitleaks' },
  { id: 'platform-alerts', name: `${ALERTS_PLATFORM.label} alerts`, category: 'platform', phase: 1, cli: ALERTS_PLATFORM.cli },
  { id: 'semgrep', name: 'Semgrep', category: 'code', phase: 2, cli: 'semgrep' },
  { id: 'electronegativity', name: 'Electronegativity', category: 'code', phase: 2, cli: 'electronegativity' },
  { id: 'trivy', name: 'Trivy', category: 'container', phase: 2, cli: 'trivy' },
  { id: 'zizmor', name: 'zizmor', category: 'container', phase: 2, cli: 'zizmor' },
  { id: 'actionlint', name: 'actionlint', category: 'container', phase: 2, cli: 'actionlint' },
  { id: 'scorecard', name: 'OpenSSF Scorecard', category: 'posture', phase: 3, cli: 'scorecard' },
  { id: 'licenses', name: 'Licenses', category: 'posture', phase: 3, cli: null },
  { id: 'zap-baseline', name: 'OWASP ZAP baseline', category: 'posture', phase: 3, cli: null },
];

// the phase whose tools run today; a later phase's tools are listed as coming
const AVAILABLE_PHASE = 2;
// Temporarily disabled (the owner, 2026-12-06: their audit rules flood the tab with false positives): listed with
// state `paused` ("Temporarily disabled"), never run by Run all, Update the stale ones or the rescan after a merge,
// and their findings are left out of the tab (security-findings.js view) and of the project panel's grades (#597).
// The list is packages/shared/security-finding-state.js PAUSED: take a tool off it to bring it back.
// A simulation (CRAFTORIO_SIMULATION_ONLY: the tests, the screenshots) keeps every tool, so the recorded outputs of
// security-demo.js still read as before.
/** Whether tool `id` is temporarily disabled (PAUSED), outside a simulation. */
const isPaused = (id, env = process.env) => FindingState.isPaused(id, env);
// infrastructure as code Trivy's misconfiguration scanner reads at the project's top folder (Terraform, Compose)
const IAC_FILE = /^(.+\.tf|docker-compose.*\.ya?ml|compose\.ya?ml)$/i;

// the lock files npm audit reads, and the package manager of each
const NPM_LOCKS = [['package-lock.json', 'npm'], ['npm-shrinkwrap.json', 'npm'], ['pnpm-lock.yaml', 'pnpm']];
// the lock and manifest files OSV-Scanner reads, by ecosystem: npm, PyPI, crates.io, Go, Maven, Packagist,
// RubyGems, NuGet, Pub, Hex. A project with only a manifest OSV-Scanner cannot resolve (a pyproject.toml without
// a lock, a build.gradle without gradle.lockfile, a .csproj without packages.lock.json) is not suggested it.
const OSV_LOCKS = [
  'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'requirements.txt', 'poetry.lock', 'Pipfile.lock', 'uv.lock', 'pdm.lock',
  'Cargo.lock', 'go.mod', 'pom.xml', 'gradle.lockfile', 'buildscript-gradle.lockfile', 'composer.lock', 'Gemfile.lock',
  'packages.lock.json', 'pubspec.lock', 'mix.lock',
];
const CODE_EXTENSIONS = new Set(['.js', '.jsx', '.ts', '.tsx', '.py', '.go', '.java', '.kt', '.cs', '.rb', '.php', '.rs', '.c', '.cpp', '.swift', '.scala']);
const CODE_FOLDERS = ['.', 'src', 'lib', 'app', 'cmd', 'pkg', 'internal'];

// how far below the project's folder a lock file is looked for (a monorepo's services/api/go.mod), and the
// folders never entered (dependencies, build output, version control)
const LOCK_DEPTH = 3;
const MAX_FOLDERS = 400;
const SKIPPED_FOLDERS = new Set(['node_modules', 'vendor', 'target', 'dist', 'build', 'out', 'venv', '__pycache__', 'bin', 'obj']);

/** The lock files OSV-Scanner knows under `folder`, relative, the top folder's first; at most LOCK_DEPTH folders down. */
function lockFiles(folder) {
  const found = [];
  let visited = 0;
  let level = [''];
  for (let depth = 0; depth <= LOCK_DEPTH && level.length && visited < MAX_FOLDERS; depth++) {
    const next = [];
    for (const rel of level) {
      if ((visited += 1) > MAX_FOLDERS) break;
      let entries = [];
      try { entries = fs.readdirSync(path.join(folder, rel), { withFileTypes: true }); } catch { continue; }
      for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        const child = rel ? `${rel}/${e.name}` : e.name;
        if (e.isFile() && OSV_LOCKS.includes(e.name)) found.push(child);
        else if (e.isDirectory() && !e.name.startsWith('.') && !SKIPPED_FOLDERS.has(e.name)) next.push(child);
      }
    }
    level = next;
  }
  return found;
}

const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const names = (dir) => { try { return fs.readdirSync(dir); } catch { return []; } };

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}


/**
 * What the project's folder says about which tools apply. Reads file names and package.json only.
 * @param {{ folder?: string, repo?: string }} project
 */
function detect(project) {
  const folder = String(project?.folder || '');
  const top = folder && isDir(folder) ? names(folder) : [];
  const has = (name) => top.includes(name) && isFile(path.join(folder, name));
  const npmLock = NPM_LOCKS.find(([name]) => has(name)) || null;
  const pkg = has('package.json') ? readJson(path.join(folder, 'package.json')) : null;
  const deps = { ...(pkg?.dependencies || {}), ...(pkg?.devDependencies || {}) };
  const workflows = path.join(folder, '.github', 'workflows');
  const code = CODE_FOLDERS.map((d) => names(path.join(folder, d)).find((n) => CODE_EXTENSIONS.has(path.extname(n)))).find(Boolean) || null;
  return {
    exists: !!top.length,
    npmLock: npmLock ? npmLock[0] : null,
    packageManager: npmLock ? npmLock[1] : null,
    lockfiles: top.length ? lockFiles(folder) : [],
    git: top.includes('.git'),
    platform: Platforms.projectPlatform(project)?.id || null,
    host: Platforms.parseRepoUrl(project?.repo)?.host || '',
    repo: Platforms.parseRepoUrl(project?.repo)?.path || '',
    dockerfile: top.find((n) => /^Dockerfile(\..+)?$/i.test(n) && isFile(path.join(folder, n))) || null,
    iac: top.find((n) => IAC_FILE.test(n) && isFile(path.join(folder, n))) || null,
    workflows: isDir(workflows) && names(workflows).some((n) => /\.ya?ml$/i.test(n)),
    electron: 'electron' in deps,
    code,
    web: !!pkg && ['react', 'vue', 'svelte', 'next', 'express', 'fastify', 'koa', 'vite'].some((d) => d in deps),
  };
}

// what suggested each tool for a project of these facts, null when the tool does not apply
const SUGGESTED_BY = {
  'npm-audit': (d) => d.npmLock,
  'osv-scanner': (d) => d.lockfiles[0] || null,
  gitleaks: (d) => (d.git ? 'git' : null),
  'platform-alerts': (d) => (d.host === ALERTS_PLATFORM.host && d.repo ? `${d.host}/${d.repo}` : null),
  semgrep: (d) => d.code,
  electronegativity: (d) => (d.electron ? 'package.json' : null),
  trivy: (d) => d.dockerfile || d.iac,
  zizmor: (d) => (d.workflows ? '.github/workflows' : null),
  actionlint: (d) => (d.workflows ? '.github/workflows' : null),
  scorecard: (d) => (d.platform && d.repo ? d.repo : null),
  licenses: (d) => d.lockfiles[0] || null,
  'zap-baseline': (d) => (d.web ? 'package.json' : null),
};

/**
 * A row per tool for a project: { id, name, category, phase, cli, soon, paused, applies, suggestedBy }.
 * `suggestedBy` is the file or fact that suggested it ('git' for a git repository), null when it does not apply;
 * `paused`: temporarily disabled (PAUSED), never run.
 * @param {ReturnType<typeof detect>} detected
 */
function toolsFor(detected) {
  return TOOLS.map((tool) => {
    const suggestedBy = SUGGESTED_BY[tool.id]?.(detected) || null;
    return { ...tool, soon: tool.phase > AVAILABLE_PHASE, paused: isPaused(tool.id), applies: !!suggestedBy, suggestedBy };
  });
}

/**
 * A tool's row as the tab reads it: toolsFor's row with its state (soon, paused, not_applicable, running, queued,
 * not_installed, failed, never, stale, ok), its last run and how to install a missing CLI.
 * `facts`: { cli, saved (the store's entry of the tool), installed, job ('running' | 'queued' | null),
 * commitsSince, remoteCommitsSince (#169: on origin/<default branch>), stale, install: { command, text, textKey,
 * download, error } }. #196: `download` (install-commands.js installDownload): the CLI installs with Craftorio's verified
 * download (tool-download.js), the row's `installDownload` when there is no command; `error`: the last download's
 * error (`installError`), the prose (installText) kept beside it.
 * @param {any} tool
 * @param {{ cli?: string | null, saved?: any, installed?: boolean, job?: string | null, commitsSince?: number | null, remoteCommitsSince?: number | null, stale?: boolean, install?: { command?: string | null, text?: string | null, textKey?: string | null, download?: boolean, error?: string | null } }} [facts]
 */
function rowOf(tool, { cli = tool.cli, saved = null, installed = true, job = null, commitsSince = null, remoteCommitsSince = null, stale = false, install = {} } = {}) {
  const row = {
    ...tool, cli, installed: null, installCommand: null, installText: null, installTextKey: null, installDownload: false, installError: null,
    lastRun: saved?.lastRun || null, durationMs: saved?.durationMs ?? null, count: saved?.count ?? null, commitsSince: null, remoteCommitsSince: null,
    error: saved?.status === 'failed' ? saved.error || 'failed' : null, simulated: !!saved?.simulated, skipped: saved?.skipped || [],
  };
  if (tool.soon) return { ...row, state: 'soon' };
  if (tool.paused) return { ...row, state: 'paused' };
  if (!tool.applies) return { ...row, state: 'not_applicable' };
  if (job) return { ...row, installed: true, state: job };
  if (!installed) return { ...row, installed: false, state: 'not_installed', installCommand: install.command || null, installText: install.command ? null : install.text || null, installTextKey: install.command ? null : install.textKey || null, installDownload: !!install.download && !install.command, installError: install.error || null };
  if (row.error) return { ...row, installed: true, state: 'failed' };
  if (!row.lastRun) return { ...row, installed: true, state: 'never' };
  return { ...row, installed: true, commitsSince, remoteCommitsSince, state: stale ? 'stale' : 'ok' };
}

/** The tool of `id`, or null. */
const toolOf = (id) => TOOLS.find((t) => t.id === id) || null;

/** The ids of the tools that run today. */
const runnableIds = () => TOOLS.filter((t) => t.phase <= AVAILABLE_PHASE).map((t) => t.id);

module.exports = {
  ALERTS_PLATFORM,
  AVAILABLE_PHASE,
  detect,
  isPaused,
  NPM_LOCKS,
  OSV_LOCKS,
  rowOf,
  runnableIds,
  toolOf,
  TOOLS,
  toolsFor,
};
