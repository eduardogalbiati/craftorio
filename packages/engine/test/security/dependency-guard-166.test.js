// #166 acceptance tests, written before the code: the check of the dependencies a run's diff adds or changes.
//
// Interface the developer implements (assumptions, documented here):
//   packages/engine/domains/security/dependency-guard.js
//   - diffDependencies({ base, head }) with base/head = { manifest: <package.json object>, lock: <package-lock.json
//     object (lockfileVersion 2/3, `packages`) or null> } → the new or changed packages:
//     [{ name, version, previous: <old version> | null, change: 'added' | 'changed', direct: <listed in head's
//     dependencies/devDependencies/optionalDependencies>, hasInstallScript: <the lock's hasInstallScript> }].
//     A package whose version did not change is not listed; a removed one neither.
//   - closeToPopular(name) → the popular package name `name` looks like (typosquatting), or null (also for the
//     popular name itself and for a name close to none).
//   - checkDependencies({ base, head, lookups, now, allowedScript }) → Promise of the dependency_check step output
//     { kind: 'dependency_check', status, packages, message }:
//       lookups (injected boundaries, never the network in tests):
//         osv(packages)        → [{ name, version, ids: ['MAL-…' | 'GHSA-…', …] }] (OSV, as the Security tab's runner)
//         signatures(packages) → [{ name, version, ok: boolean }]       (`npm audit signatures`)
//         registry(name, version) → { publishedAt: ISO, weeklyDownloads: number, maintainerChangedAt: ISO | null }
//         installScript(name, version) → the command its install script runs (string) or null
//       allowedScript(name, version) → true when the owner allowed this package's install script once.
//     packages: each new or changed package with { name, version, previous, change, direct, malicious: [MAL- ids],
//       signature: 'ok' | 'failed', warnings: [codes], installScript: string | null }.
//     Warning codes: 'recent_publish' (published less than 30 days before `now`), 'low_downloads' (very few weekly
//       downloads), 'typosquat' (closeToPopular), 'maintainer_changed' (a maintainer changed recently),
//       'install_script' (an install script not allowed yet).
//     status: 'skipped' (nothing added or changed), 'fail' (a MAL- advisory or a failed signature), 'gate' (a new
//       direct dependency, a warning or an install script not allowed), 'pass' (only clean updates).
//   - allowInstallScript(dir, name, version) / installScriptAllowed(dir, name, version): the owner's "allow once",
//     remembered per package and version in a file under `dir` (the workspace).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const load = () => require('../../domains/security/dependency-guard');

const NOW = new Date('2026-12-01T12:00:00Z');
const daysAgo = (n) => new Date(NOW.getTime() - n * 86400000).toISOString();

function tmpDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  return dir;
}

// A project snapshot: package.json dependencies and the lockfile v3 entries ({ name: version | { version, hasInstallScript } })
function snapshot(deps, lockEntries = deps, devDeps = {}) {
  const packages = { '': { name: 'app', version: '1.0.0', dependencies: deps, devDependencies: devDeps } };
  for (const [name, v] of Object.entries(lockEntries)) {
    const e = typeof v === 'string' ? { version: v } : v;
    packages[`node_modules/${name}`] = { version: e.version, resolved: `https://registry.npmjs.org/${name}/-/${name}-${e.version}.tgz`, ...(e.hasInstallScript ? { hasInstallScript: true } : {}) };
  }
  return { manifest: { name: 'app', version: '1.0.0', dependencies: deps, devDependencies: devDeps }, lock: { name: 'app', lockfileVersion: 3, packages } };
}

// Boundaries answering "clean, old, popular, signed" unless told otherwise
function lookups({ mal = {}, badSignature = [], registry = {}, scripts = {} } = {}) {
  return {
    osv: async (pkgs) => pkgs.filter((p) => mal[p.name]).map((p) => ({ name: p.name, version: p.version, ids: mal[p.name] })),
    signatures: async (pkgs) => pkgs.map((p) => ({ name: p.name, version: p.version, ok: !badSignature.includes(p.name) })),
    registry: async (name) => ({ publishedAt: daysAgo(900), weeklyDownloads: 5000000, maintainerChangedAt: null, ...(registry[name] || {}) }),
    installScript: async (name) => scripts[name] || null,
  };
}

const BASE = snapshot({ lodash: '^4.17.21', express: '^4.19.0' }, { lodash: '4.17.21', express: '4.19.2' });
const byName = (r, name) => r.packages.find((p) => p.name === name);

// ---- diffDependencies ------------------------------------------------------------------------

test('#166 diffDependencies lists a new direct dependency as added and direct', () => {
  const { diffDependencies } = load();
  const head = snapshot({ lodash: '^4.17.21', express: '^4.19.0', 'left-padder': '^1.0.0' }, { lodash: '4.17.21', express: '4.19.2', 'left-padder': '1.0.0' });
  const list = diffDependencies({ base: BASE, head });
  assert.deepEqual(list.map((p) => [p.name, p.version, p.previous, p.change, p.direct]), [['left-padder', '1.0.0', null, 'added', true]]);
});

test('#166 diffDependencies lists a version bump of an existing dependency as changed, with its previous version', () => {
  const { diffDependencies } = load();
  const head = snapshot({ lodash: '^4.17.22', express: '^4.19.0' }, { lodash: '4.17.22', express: '4.19.2' });
  const list = diffDependencies({ base: BASE, head });
  assert.deepEqual(list.map((p) => [p.name, p.version, p.previous, p.change, p.direct]), [['lodash', '4.17.22', '4.17.21', 'changed', true]]);
});

test('#166 diffDependencies lists a new transitive package from the lock file as not direct', () => {
  const { diffDependencies } = load();
  const head = snapshot({ lodash: '^4.17.21', express: '^4.19.0' }, { lodash: '4.17.21', express: '4.19.2', 'tiny-dep': '0.2.0' });
  const list = diffDependencies({ base: BASE, head });
  assert.deepEqual(list.map((p) => [p.name, p.change, p.direct]), [['tiny-dep', 'added', false]]);
});

test('#166 diffDependencies lists nothing when no dependency changed, and nothing for a removed one', () => {
  const { diffDependencies } = load();
  assert.deepEqual(diffDependencies({ base: BASE, head: BASE }), []);
  const removed = snapshot({ lodash: '^4.17.21' }, { lodash: '4.17.21' });
  assert.deepEqual(diffDependencies({ base: BASE, head: removed }), []);
});

test('#166 diffDependencies counts a new devDependency as a new direct dependency', () => {
  const { diffDependencies } = load();
  const head = snapshot({ lodash: '^4.17.21', express: '^4.19.0' }, { lodash: '4.17.21', express: '4.19.2', vitestt: '1.0.0' }, { vitestt: '^1.0.0' });
  const list = diffDependencies({ base: BASE, head });
  assert.deepEqual(list.map((p) => [p.name, p.change, p.direct]), [['vitestt', 'added', true]]);
});

test('#166 diffDependencies reads the lock file\'s hasInstallScript', () => {
  const { diffDependencies } = load();
  const head = snapshot({ lodash: '^4.17.21', express: '^4.19.0', 'native-thing': '^2.0.0' }, { lodash: '4.17.21', express: '4.19.2', 'native-thing': { version: '2.0.0', hasInstallScript: true } });
  const [p] = diffDependencies({ base: BASE, head });
  assert.equal(p.name, 'native-thing');
  assert.equal(p.hasInstallScript, true);
});

// ---- closeToPopular (typosquatting) ------------------------------------------------------------

test('#166 closeToPopular finds the popular package a typosquat name imitates', () => {
  const { closeToPopular } = load();
  assert.equal(closeToPopular('lodahs'), 'lodash');
  assert.equal(closeToPopular('expres'), 'express');
  assert.equal(closeToPopular('reactt'), 'react');
});

test('#166 closeToPopular answers null for the popular name itself and for an unrelated name', () => {
  const { closeToPopular } = load();
  assert.equal(closeToPopular('lodash'), null);
  assert.equal(closeToPopular('express'), null);
  assert.equal(closeToPopular('report-column-formatter'), null);
});

// ---- checkDependencies -----------------------------------------------------------------------

test('#166 a package with a recorded MAL- advisory fails the check', async () => {
  const { checkDependencies } = load();
  const head = snapshot({ lodash: '^4.17.21', express: '^4.19.0', 'evil-helper': '^1.0.0' }, { lodash: '4.17.21', express: '4.19.2', 'evil-helper': '1.0.0' });
  const r = await checkDependencies({ base: BASE, head, lookups: lookups({ mal: { 'evil-helper': ['MAL-2026-1234'] } }), now: NOW, allowedScript: () => false });
  assert.equal(r.kind, 'dependency_check');
  assert.equal(r.status, 'fail');
  assert.deepEqual(byName(r, 'evil-helper').malicious, ['MAL-2026-1234']);
  assert.match(r.message, /evil-helper/);
  assert.match(r.message, /MAL-2026-1234/);
});

test('#166 a MAL- advisory on a transitive package also fails the check', async () => {
  const { checkDependencies } = load();
  const head = snapshot({ lodash: '^4.17.21', express: '^4.19.0' }, { lodash: '4.17.21', express: '4.19.2', 'sneaky-sub': '0.0.1' });
  const r = await checkDependencies({ base: BASE, head, lookups: lookups({ mal: { 'sneaky-sub': ['MAL-2026-9'] } }), now: NOW, allowedScript: () => false });
  assert.equal(r.status, 'fail');
});

test('#166 a vulnerability that is not a MAL- advisory does not fail the check by itself', async () => {
  const { checkDependencies } = load();
  const head = snapshot({ lodash: '^4.17.22', express: '^4.19.0' }, { lodash: '4.17.22', express: '4.19.2' });
  const r = await checkDependencies({ base: BASE, head, lookups: lookups({ mal: { lodash: ['GHSA-xxxx-yyyy-zzzz'] } }), now: NOW, allowedScript: () => false });
  assert.notEqual(r.status, 'fail');
  assert.deepEqual(byName(r, 'lodash').malicious, []);
});

test('#166 a failed npm audit signature fails the check', async () => {
  const { checkDependencies } = load();
  const head = snapshot({ lodash: '^4.17.22', express: '^4.19.0' }, { lodash: '4.17.22', express: '4.19.2' });
  const r = await checkDependencies({ base: BASE, head, lookups: lookups({ badSignature: ['lodash'] }), now: NOW, allowedScript: () => false });
  assert.equal(r.status, 'fail');
  assert.equal(byName(r, 'lodash').signature, 'failed');
});

test('#166 a typosquat name gets a warning and goes to the gate', async () => {
  const { checkDependencies } = load();
  const head = snapshot({ lodash: '^4.17.21', express: '^4.19.0', lodahs: '^1.0.0' }, { lodash: '4.17.21', express: '4.19.2', lodahs: '1.0.0' });
  const r = await checkDependencies({ base: BASE, head, lookups: lookups(), now: NOW, allowedScript: () => false });
  assert.equal(r.status, 'gate');
  assert.ok(byName(r, 'lodahs').warnings.includes('typosquat'), `warnings: ${JSON.stringify(byName(r, 'lodahs').warnings)}`);
  assert.match(r.message, /lodash/, 'the message says which popular package it looks like');
});

test('#166 a package published less than 30 days ago gets a warning; one published long ago does not', async () => {
  const { checkDependencies } = load();
  const head = snapshot({ lodash: '^4.17.22', express: '^4.19.0' }, { lodash: '4.17.22', express: '4.19.2' });
  const recent = await checkDependencies({ base: BASE, head, lookups: lookups({ registry: { lodash: { publishedAt: daysAgo(5) } } }), now: NOW, allowedScript: () => false });
  assert.ok(byName(recent, 'lodash').warnings.includes('recent_publish'));
  assert.equal(recent.status, 'gate', 'a warning on an update goes to the gate too');
  const old = await checkDependencies({ base: BASE, head, lookups: lookups({ registry: { lodash: { publishedAt: daysAgo(45) } } }), now: NOW, allowedScript: () => false });
  assert.equal(byName(old, 'lodash').warnings.includes('recent_publish'), false);
});

test('#166 very few weekly downloads and a recent maintainer change are warnings', async () => {
  const { checkDependencies } = load();
  const head = snapshot({ lodash: '^4.17.22', express: '^4.19.0' }, { lodash: '4.17.22', express: '4.19.2' });
  const r = await checkDependencies({ base: BASE, head, lookups: lookups({ registry: { lodash: { weeklyDownloads: 12, maintainerChangedAt: daysAgo(3) } } }), now: NOW, allowedScript: () => false });
  const warnings = byName(r, 'lodash').warnings;
  assert.ok(warnings.includes('low_downloads'), `warnings: ${JSON.stringify(warnings)}`);
  assert.ok(warnings.includes('maintainer_changed'), `warnings: ${JSON.stringify(warnings)}`);
  assert.equal(r.status, 'gate');
});

test('#166 a new direct dependency with clean checks goes to the gate', async () => {
  const { checkDependencies } = load();
  const head = snapshot({ lodash: '^4.17.21', express: '^4.19.0', 'report-column-formatter': '^3.1.0' }, { lodash: '4.17.21', express: '4.19.2', 'report-column-formatter': '3.1.0' });
  const r = await checkDependencies({ base: BASE, head, lookups: lookups(), now: NOW, allowedScript: () => false });
  assert.equal(r.status, 'gate');
  const p = byName(r, 'report-column-formatter');
  assert.equal(p.direct, true);
  assert.equal(p.change, 'added');
  assert.deepEqual(p.warnings, []);
  assert.deepEqual(p.malicious, []);
  assert.equal(p.signature, 'ok');
});

test('#166 a version bump of an existing clean dependency passes with no gate', async () => {
  const { checkDependencies } = load();
  const head = snapshot({ lodash: '^4.17.22', express: '^4.19.0' }, { lodash: '4.17.22', express: '4.19.2' });
  const r = await checkDependencies({ base: BASE, head, lookups: lookups(), now: NOW, allowedScript: () => false });
  assert.equal(r.status, 'pass');
  assert.deepEqual(r.packages.map((p) => [p.name, p.previous, p.version, p.change]), [['lodash', '4.17.21', '4.17.22', 'changed']]);
});

test('#166 no dependency change skips the check', async () => {
  const { checkDependencies } = load();
  const r = await checkDependencies({ base: BASE, head: BASE, lookups: lookups(), now: NOW, allowedScript: () => false });
  assert.equal(r.status, 'skipped');
  assert.equal(r.skip_reason, 'no_change');
  assert.deepEqual(r.packages, []);
});

test('#166 a package with an install script not allowed yet goes to the gate, naming what the script runs', async () => {
  const { checkDependencies } = load();
  const head = snapshot({ lodash: '^4.17.21', express: '^4.19.0' }, { lodash: '4.17.21', express: '4.19.2', 'native-thing': { version: '2.0.0', hasInstallScript: true } });
  const r = await checkDependencies({ base: BASE, head, lookups: lookups({ scripts: { 'native-thing': 'node ./scripts/postinstall.js' } }), now: NOW, allowedScript: () => false });
  assert.equal(r.status, 'gate');
  const p = byName(r, 'native-thing');
  assert.equal(p.installScript, 'node ./scripts/postinstall.js');
  assert.ok(p.warnings.includes('install_script'), `warnings: ${JSON.stringify(p.warnings)}`);
  assert.match(r.message, /native-thing/);
  assert.match(r.message, /node \.\/scripts\/postinstall\.js/);
});

test('#166 an install script the owner allowed for this package and version does not stop the run again', async () => {
  const { checkDependencies } = load();
  const head = snapshot({ lodash: '^4.17.21', express: '^4.19.0' }, { lodash: '4.17.21', express: '4.19.2', 'native-thing': { version: '2.0.0', hasInstallScript: true } });
  const allowedScript = (name, version) => name === 'native-thing' && version === '2.0.0';
  const r = await checkDependencies({ base: BASE, head, lookups: lookups({ scripts: { 'native-thing': 'node ./scripts/postinstall.js' } }), now: NOW, allowedScript });
  assert.equal(r.status, 'pass');
  assert.equal(byName(r, 'native-thing').warnings.includes('install_script'), false);
});

test('#166 malicious wins over a gate: a MAL- package next to a new direct dependency fails the check', async () => {
  const { checkDependencies } = load();
  const head = snapshot({ lodash: '^4.17.21', express: '^4.19.0', lodahs: '^1.0.0', 'evil-helper': '^1.0.0' }, { lodash: '4.17.21', express: '4.19.2', lodahs: '1.0.0', 'evil-helper': '1.0.0' });
  const r = await checkDependencies({ base: BASE, head, lookups: lookups({ mal: { 'evil-helper': ['MAL-2026-1234'] } }), now: NOW, allowedScript: () => false });
  assert.equal(r.status, 'fail');
});

// ---- allow an install script once (remembered per package and version) ----------------------

test('#166 an install script allowed once is remembered for that package and version only', (t) => {
  const { allowInstallScript, installScriptAllowed } = load();
  const dir = tmpDir(t, 'deps-guard-166-');
  assert.equal(installScriptAllowed(dir, 'native-thing', '2.0.0'), false);
  allowInstallScript(dir, 'native-thing', '2.0.0');
  assert.equal(installScriptAllowed(dir, 'native-thing', '2.0.0'), true);
  assert.equal(installScriptAllowed(dir, 'native-thing', '2.0.1'), false, 'another version asks again');
  assert.equal(installScriptAllowed(dir, 'other-thing', '2.0.0'), false);
});

test('#166 an allowed install script survives a restart (read back from the workspace)', (t) => {
  const dir = tmpDir(t, 'deps-guard-166-');
  load().allowInstallScript(dir, '@scope/native', '1.2.3');
  delete require.cache[require.resolve('../../domains/security/dependency-guard')];
  assert.equal(load().installScriptAllowed(dir, '@scope/native', '1.2.3'), true);
});
