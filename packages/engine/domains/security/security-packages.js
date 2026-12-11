// @ts-check
// #170: the packages of findings the Security tab suggests, by rule (no model, no Product Owner call): the owner
// prioritizes a package as ONE issue and ONE run of workflows/security.yaml (channels/security.js
// security:createPackageIssue).
// - suggestPackages(findings): the open findings (state new / known) of a view (security-findings.js view) →
//   [{ id, kind, title, findingIds, count, tools, ecosystem?, packages? }], in this order:
//   'malicious' (a dependency with a MAL- id, security-findings.js isMalicious: each alone, always first),
//   'dependencies' (every upgrade of one ecosystem that is no major upgrade: one run upgrades them all),
//   'major' (each major upgrade of a package on its own: it has its gate and its risk; an upgrade whose major is
//   unknown counts as one), 'unfixed' (a dependency with no fixed version yet, per package), 'code' (the findings
//   of the same rule or the same folder together), 'secret' (one per secret: each needs its own rotation).
//   A package's `id` stays the same for the same findings, whatever their order, so a prioritized package is
//   recognised later (a new finding joins it): `dependencies:<ecosystem>`, `major:<ecosystem>:<package>`,
//   `code:<its first folder>`, `secret:<finding id>`. Pure: no file, no process.
//   #255: a code finding with no file joins by its rule only (never the root's files under './'); a package of
//   such findings only is `code:rule:<its first rule>`.

'use strict';

const path = require('path');
const { severityRank: rank } = require('@craftorio/shared/security-finding-state');
const { isMalicious, packageKey } = require('./security-findings');
const { majorOf } = require('./security-parsers');
const { highest } = require('./security-workflow');

// the order the packages are shown in: a malicious package first
const KIND_ORDER = ['malicious', 'dependencies', 'major', 'unfixed', 'code', 'secret'];

const isOpen = (f) => f && (f.state === 'new' || f.state === 'known');
const unique = (list) => [...new Set(list.filter(Boolean))];
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const worst = (list) => Math.min(...list.map((f) => rank(f.severity)));
const ecosystemOf = (f) => String(f.ecosystem || 'npm');
const folderOf = (file) => `${path.posix.dirname(String(file || '').replace(/\\/g, '/'))}/`;

function packageOf(id, kind, list, title, more = {}) {
  const findingIds = list.map((f) => f.id);
  return { id, kind, title, findingIds, count: findingIds.length, tools: unique(list.flatMap((f) => f.tools || [])), ...more };
}

// the open findings of `list` grouped by `keyOf` (a Map in the first-seen order)
function groupBy(list, keyOf) {
  const out = new Map();
  for (const f of list) {
    const key = keyOf(f);
    out.set(key, [...(out.get(key) || []), f]);
  }
  return out;
}

// code findings joined when they share a rule or a folder (connected components)
function codeGroups(list) {
  const parent = list.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const first = new Map();
  list.forEach((f, i) => {
    // #255: a finding with no file has no folder: it joins by its rule only, never the root's files under './'
    for (const key of [f.rule ? `rule:${f.rule}` : '', f.file ? `folder:${folderOf(f.file)}` : ''].filter(Boolean)) {
      if (first.has(key)) parent[find(i)] = find(first.get(key));
      else first.set(key, i);
    }
  });
  return [...groupBy(list.map((f, i) => ({ f, i })), (x) => find(x.i)).values()].map((xs) => xs.map((x) => x.f));
}

// #255: the folders of the findings that name a file
const foldersOf = (list) => unique(list.filter((f) => f.file).map((f) => folderOf(f.file))).sort();

// #255: a group of file-less findings only is named after its first rule ('code:rule:<rule>'), never 'code:./'
function codeId(list) {
  const folder = foldersOf(list)[0];
  return folder ? `code:${folder}` : `code:rule:${unique(list.map((f) => f.rule)).sort()[0] || list[0]?.id || ''}`;
}

function codeTitle(list) {
  const folders = foldersOf(list);
  const rules = unique(list.map((f) => f.rule)).sort();
  const n = plural(list.length, 'code finding');
  if (folders.length === 1 && list.every((f) => f.file)) return `${n} in ${folders[0]}`;
  if (!folders.length) return `${rules.join(', ') || 'code'} · ${n}`;
  if (rules.length === 1) return `${rules[0]} · ${n}`;
  return `${n} in ${folders.join(', ')}`;
}

/**
 * The packages of the open findings of `findings` (view findings).
 * @param {any[]} findings
 */
function suggestPackages(findings) {
  const open = (Array.isArray(findings) ? findings : []).filter(isOpen).sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const out = [];
  const deps = open.filter((f) => f.kind === 'dependency');
  for (const f of deps.filter(isMalicious)) {
    out.push(packageOf(`malicious:${f.id}`, 'malicious', [f], `${f.package}${f.version ? ` ${f.version}` : ''} · malicious package`, { ecosystem: ecosystemOf(f), packages: [f.package] }));
  }
  const safe = deps.filter((f) => !isMalicious(f));
  for (const [eco, list] of groupBy(safe.filter((f) => f.fixedIn && f.major === false), ecosystemOf)) {
    const names = unique(list.map((f) => f.package)).sort();
    out.push(packageOf(`dependencies:${eco}`, 'dependencies', list, `${plural(names.length, `${eco} package`)} · ${plural(list.length, 'finding')}`, { ecosystem: eco, packages: names }));
  }
  for (const list of groupBy(safe.filter((f) => f.fixedIn && f.major !== false), (f) => `${ecosystemOf(f)}:${packageKey(f.package)}`).values()) {
    const f = list[0];
    const to = highest(list.map((x) => String(x.fixedIn)));
    const from = f.version ? `${majorOf(f.version) || f.version} → ` : 'to ';
    out.push(packageOf(`major:${ecosystemOf(f)}:${packageKey(f.package)}`, 'major', list, `${f.package} ${from}${majorOf(to) || to} · ${plural(list.length, 'finding')}`, { ecosystem: ecosystemOf(f), packages: [f.package] }));
  }
  for (const list of groupBy(safe.filter((f) => !f.fixedIn), (f) => `${ecosystemOf(f)}:${packageKey(f.package)}`).values()) {
    const f = list[0];
    out.push(packageOf(`unfixed:${ecosystemOf(f)}:${packageKey(f.package)}`, 'unfixed', list, `${f.package} · no fixed version · ${plural(list.length, 'finding')}`, { ecosystem: ecosystemOf(f), packages: [f.package] }));
  }
  for (const list of codeGroups(open.filter((f) => f.kind !== 'dependency' && f.kind !== 'secret'))) {
    out.push(packageOf(codeId(list), 'code', list, codeTitle(list)));
  }
  for (const f of open.filter((x) => x.kind === 'secret')) {
    out.push(packageOf(`secret:${f.id}`, 'secret', [f], `${f.rule || 'secret'} in ${f.file || 'the repository'}${f.line ? `:${f.line}` : ''}`));
  }
  const byId = new Map(open.map((f) => [f.id, f]));
  const severity = (p) => worst(p.findingIds.map((id) => byId.get(id)));
  return out.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || severity(a) - severity(b) || a.id.localeCompare(b.id));
}

module.exports = {
  KIND_ORDER,
  suggestPackages,
};
