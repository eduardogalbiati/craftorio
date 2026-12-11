// @ts-check
// The Security tab's parsers (#154): each tool's own output turned into the same raw finding
// { tool, kind: dependency | secret | code, severity: critical | high | medium | low, cvss, title, package,
//   version, ids, rule, file, line, commit, fixedIn, major, path, urls }:
// - parseNpmAudit: `npm audit --json` (report version 2, with the lock file for the installed versions) and
//   the older `advisories` report (npm 6, `pnpm audit --json`);
// - parseOsv: `osv-scanner --format json`;
// - parseGitleaks: the findings of engine/secret-scan.js (rule, file, line, commit: never a value);
// - parseDependabot, parseCodeScanning, parseSecretScanning: GitHub's alerts as `gh api` answers them. A secret
//   scanning alert's `secret` is never copied, whatever the caller passes;
// - #155 (phase 2): parseSemgrep (`semgrep --json`), parseTrivy (`trivy fs --format json`: dependencies and
//   misconfigurations), parseZizmor (`zizmor --format json`), parseActionlint (`actionlint -format '{{json .}}'`),
//   parseElectronegativity (its JSON issues). A missing or empty report is no finding.
//   #255: every file path relative to the scanned folder (relativeTo: './' dropped, WSL /mnt/<d>/ as <d>:/, SARIF
//   URIs decoded), zizmor's too.
// Pure: nothing here reads a file or starts a process. security-findings.js merges what they return.

'use strict';

const { SEVERITIES } = require('@craftorio/shared/security-finding-state');
const ID_PATTERN = /\b(CVE-\d{4}-\d{4,}|GHSA(?:-[23456789cfghjmpqrvwx]{4}){3})\b/gi;

/** A tool's severity word as one of SEVERITIES ('moderate' is medium, 'info' low); `fallback` when unknown. */
function severityOf(word, fallback = 'medium') {
  const s = String(word || '').toLowerCase();
  if (SEVERITIES.includes(s)) return s;
  if (s === 'moderate' || s === 'warning') return 'medium';
  if (s === 'info' || s === 'note' || s === 'informational') return 'low';
  if (s === 'error') return 'high';
  return fallback;
}

/** The severity of a CVSS base score. */
function severityOfScore(score) {
  const n = Number(score);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n >= 9 ? 'critical' : n >= 7 ? 'high' : n >= 4 ? 'medium' : 'low';
}

const scoreOf = (x) => (Number.isFinite(Number(x)) && Number(x) > 0 ? Math.round(Number(x) * 10) / 10 : null);

/** The CVE and GHSA ids named in `texts`, upper case, each once. */
function idsIn(...texts) {
  const out = new Set();
  for (const t of texts.flat()) for (const m of String(t || '').matchAll(ID_PATTERN)) out.add(m[1].toUpperCase());
  return [...out];
}

// the numbers of a version ("v1.2.3-beta" → [1, 2, 3])
const parts = (v) => String(v || '').replace(/^[^\d]*/, '').split(/[.+-]/).slice(0, 3).map((n) => parseInt(n, 10)).map((n) => (Number.isFinite(n) ? n : 0));

/** -1, 0 or 1: version `a` against `b` by their first three numbers. */
function compareVersions(a, b) {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0) ? -1 : 1;
  return 0;
}

/**
 * The major of a version by semver (#167): its first number, or `0.<minor>` for a 0.x, whose minor breaks
 * ("5.0.2" → "5", "v0.7.0" → "0.7"). Only a leading `v`, `^`, `~` or `=` is skipped: '' when the value does not
 * start with a version ('', "latest", "from 5.0.2 to 6.0.0").
 */
function majorOf(version) {
  const s = String(version ?? '').trim();
  if (!/^[vV^~=]*\d/.test(s)) return '';
  const [major, minor] = parts(s);
  return major === 0 ? `0.${minor || 0}` : String(major);
}

/**
 * Whether going from `from` to `to` is a breaking upgrade by semver: another major, or another minor of a 0.x.
 * null when either is unknown.
 */
function isMajorUpgrade(from, to) {
  const [a, b] = [majorOf(from), majorOf(to)];
  if (!a || !b) return null;
  return a !== b;
}

// the version that ends a range such as "<4.17.21" or ">=1.0.0 <1.2.6", null for "<=1.2.5" or "*"
function fixedFromRange(range) {
  const all = [...String(range || '').matchAll(/<\s*(\d[\w.+-]*)/g)].filter((m) => String(range)[m.index + 1] !== '=');
  return all.length ? all[all.length - 1][1] : null;
}

const base = (tool, kind) => ({
  tool, kind, severity: 'medium', cvss: null, title: '', package: '', version: '', ecosystem: '', ids: [], rule: '', file: '', line: 0, commit: '',
  fixedIn: null, major: null, path: [], urls: [],
});

// #256: a finding's end line when the tool gives one past its first line ({ endLine }), else nothing (no key, so a
// single-line finding reads as before)
const endOf = (line, end) => (Number(end) > Number(line) ? { endLine: Number(end) } : {});

// ---- npm audit --------------------------------------------------------------------------------

// the chain from a direct dependency down to `name` through the report's `effects`
function npmPath(vulns, name) {
  const chain = [name];
  const seen = new Set(chain);
  let at = vulns[name];
  while (at && !at.isDirect) {
    const up = (at.effects || []).find((n) => vulns[n] && !seen.has(n));
    if (!up) break;
    chain.unshift(up);
    seen.add(up);
    at = vulns[up];
  }
  // a chain that never reached a direct dependency says nothing of where the package comes from
  return at?.isDirect ? chain : [];
}

// the installed version of the package at `node` ("node_modules/a/node_modules/b") in a parsed lock file
const lockedVersion = (lock, node) => String(lock?.packages?.[node]?.version || lock?.dependencies?.[String(node).split('node_modules/').pop() || '']?.version || '');

function npmV2(report, lock, file) {
  const vulns = report.vulnerabilities || {};
  const out = [];
  for (const entry of Object.values(vulns)) {
    const version = lockedVersion(lock, (entry.nodes || [])[0]);
    for (const via of entry.via || []) {
      if (!via || typeof via !== 'object') continue; // a name: the advisory is on that package's own entry
      const fixedIn = fixedFromRange(via.range);
      out.push({
        ...base('npm-audit', 'dependency'),
        ecosystem: 'npm',
        file,
        severity: severityOf(via.severity, severityOf(entry.severity)),
        cvss: scoreOf(via.cvss?.score),
        title: String(via.title || ''),
        package: String(via.name || entry.name || ''),
        version,
        ids: idsIn(via.url, via.title),
        fixedIn,
        major: entry.fixAvailable && typeof entry.fixAvailable === 'object' && entry.fixAvailable.name === entry.name ? !!entry.fixAvailable.isSemVerMajor : isMajorUpgrade(version, fixedIn),
        path: npmPath(vulns, entry.name),
        urls: via.url ? [String(via.url)] : [],
      });
    }
  }
  return out;
}

function npmLegacy(report, file) {
  return Object.values(report.advisories || {}).map((a) => {
    const found = (a.findings || [])[0] || {};
    const version = String(found.version || '');
    const fixedIn = String(a.patched_versions || '').match(/>=?\s*(\d[\w.+-]*)/)?.[1] || null;
    return {
      ...base('npm-audit', 'dependency'),
      ecosystem: 'npm',
      file,
      severity: severityOf(a.severity),
      cvss: scoreOf(a.cvss?.score),
      title: String(a.title || ''),
      package: String(a.module_name || ''),
      version,
      ids: idsIn(a.cves || [], a.github_advisory_id, a.url),
      fixedIn,
      major: isMajorUpgrade(version, fixedIn),
      path: String((found.paths || [])[0] || a.module_name || '').split('>').map((s) => s.trim().replace(/@[^@/]+$/, '')).filter(Boolean),
      urls: a.url ? [String(a.url)] : [],
    };
  });
}

/**
 * The findings of an `npm audit --json` (or `pnpm audit --json`) report. `lock`: the parsed package-lock.json,
 * for the installed versions the report does not carry. Throws when `report` is not an audit report.
 * @param {any} report @param {any} [lock] @param {string} [file] the lock file audited
 */
function parseNpmAudit(report, lock = null, file = 'package-lock.json') {
  if (report && typeof report.vulnerabilities === 'object' && report.vulnerabilities) return npmV2(report, lock, file);
  if (report && typeof report.advisories === 'object' && report.advisories) return npmLegacy(report, file);
  throw new Error(report?.error?.summary || report?.message || 'npm audit did not answer with a report');
}

// ---- OSV-Scanner ------------------------------------------------------------------------------

// the lowest fixed version above the installed one that the advisory names for this package of this ecosystem
// (PyPI, Go, crates.io, Maven... as well as npm); a GIT range's `fixed` is a commit, never a version
function osvFixed(vuln, { name, version, ecosystem }) {
  const mine = (a) => (!a.package?.name || a.package.name === name) && (!ecosystem || !a.package?.ecosystem || String(a.package.ecosystem).split(':')[0] === ecosystem);
  const fixed = (vuln.affected || []).filter(mine)
    .flatMap((a) => (a.ranges || []).filter((r) => r.type !== 'GIT').flatMap((r) => (r.events || []).map((e) => e.fixed))).filter(Boolean).map(String);
  const above = fixed.filter((f) => !version || compareVersions(f, version) > 0).sort(compareVersions);
  return above[0] || null;
}

// #255: a WSL path of a Windows drive in its drive form ('/mnt/c/work' → 'c:/work'), to compare it with the other
const driveForm = (p) => p.replace(/^\/mnt\/([A-Za-z])(?=\/|$)/, '$1:');

// a lock file's path as the report names it (absolute), relative to the scanned folder, with forward slashes;
// #255: a relative path without its leading './', the folder compared case-insensitively and across WSL
// ('/mnt/c/proj' and 'C:/proj')
function relativeTo(root, file) {
  const r = driveForm(String(root || '').replace(/\\/g, '/').replace(/\/+$/, ''));
  const f = String(file || '').replace(/\\/g, '/').replace(/^(\.\/)+/, '');
  const d = driveForm(f);
  return r && d.toLowerCase().startsWith(`${r.toLowerCase()}/`) ? d.slice(r.length + 1) : f;
}

/**
 * The findings of an `osv-scanner --format json` report, whatever the ecosystem (npm, PyPI, Go, crates.io,
 * Maven, Packagist, RubyGems, NuGet...): the advisory's own id and its aliases are the finding's ids
 * (GHSA-, CVE-, RUSTSEC-, PYSEC-, GO-...), `file` the lock file that names the package (relative to `root`).
 * Throws when `report` has no `results`.
 * @param {any} report @param {string} [root] the scanned folder
 */
function parseOsv(report, root = '') {
  if (!report || !Array.isArray(report.results)) throw new Error('OSV-Scanner did not answer with a report');
  const out = [];
  for (const result of report.results) {
    for (const pkg of result.packages || []) {
      const name = String(pkg.package?.name || '');
      const version = String(pkg.package?.version || '');
      const ecosystem = String(pkg.package?.ecosystem || '').split(':')[0];
      const vulns = pkg.vulnerabilities || [];
      // the report groups the entries of one vulnerability (its PYSEC-, GHSA- and GO- records): one finding per
      // group; an entry in no group stands alone
      const grouped = new Set((pkg.groups || []).flatMap((g) => g.ids || []));
      const groups = [...(pkg.groups || []), ...vulns.filter((v) => !grouped.has(v.id)).map((v) => ({ ids: [v.id] }))];
      for (const group of groups) {
        const members = vulns.filter((v) => (group.ids || []).includes(v.id));
        if (!members.length) continue;
        const cvss = scoreOf(group.max_severity);
        const word = members.map((v) => v.database_specific?.severity).find(Boolean);
        const fixedIn = members.map((v) => osvFixed(v, { name, version, ecosystem })).filter(Boolean).sort(compareVersions)[0] || null;
        const ids = [...(group.ids || []), ...(group.aliases || []), ...members.flatMap((v) => v.aliases || [])];
        out.push({
          ...base('osv-scanner', 'dependency'),
          severity: word ? severityOf(word) : severityOfScore(cvss) || 'medium',
          cvss,
          title: String(members.map((v) => v.summary).find(Boolean) || members[0].id || ''),
          package: name,
          version,
          ecosystem,
          ids: [...new Set(ids.filter(Boolean).map((id) => String(id).toUpperCase()))],
          file: relativeTo(root, result.source?.path),
          fixedIn,
          major: isMajorUpgrade(version, fixedIn),
          // the report does not say through which package it comes
          path: [],
          urls: [...new Set(members.flatMap((v) => (v.references || []).map((r) => String(r?.url || ''))).filter((u) => /^https:\/\//.test(u)))].slice(0, 3),
        });
      }
    }
  }
  return out;
}

// ---- gitleaks ---------------------------------------------------------------------------------

/**
 * The findings of a gitleaks scan as engine/secret-scan.js reads them: { rule, file, line, endLine?, commit }.
 * @param {{ rule: string, file: string, line: number, endLine?: number, commit: string }[]} findings
 */
function parseGitleaks(findings) {
  return (findings || []).map((f) => ({
    ...base('gitleaks', 'secret'),
    severity: 'high',
    rule: String(f.rule || ''),
    file: String(f.file || ''),
    line: Number(f.line) || 0,
    ...endOf(f.line, f.endLine),
    commit: String(f.commit || ''),
  }));
}

// ---- phase 2 (#155): Semgrep, Trivy, zizmor, actionlint, Electronegativity ---------------------

const listOf = (x) => (Array.isArray(x) ? x : []);
const firstLine = (text) => String(text || '').split('\n')[0].slice(0, 200);

/**
 * The findings of a `semgrep --json` report: a code finding per result (ERROR high, WARNING medium, INFO low),
 * its file relative to `root` with forward slashes. A missing report is no finding.
 * @param {any} report @param {string} [root] the scanned folder
 */
function parseSemgrep(report, root = '') {
  return listOf(report?.results).map((r) => {
    const meta = r.extra?.metadata || {};
    return {
      ...base('semgrep', 'code'),
      severity: severityOf(r.extra?.severity),
      title: firstLine(r.extra?.message || r.check_id),
      rule: String(r.check_id || ''),
      file: relativeTo(root, r.path),
      line: Number(r.start?.line) || 0,
      ...endOf(r.start?.line, r.end?.line),
      ids: idsIn(listOf(meta.references), meta.cve),
      urls: listOf(meta.references).map(String).filter((u) => /^https:\/\//.test(u)).slice(0, 3),
    };
  });
}

// Trivy's package types as the ecosystems OSV-Scanner and the advisories name (so the dependency findings read alike)
const TRIVY_ECOSYSTEMS = {
  bundler: 'RubyGems',
  cargo: 'crates.io',
  composer: 'Packagist',
  'dotnet-core': 'NuGet',
  gemspec: 'RubyGems',
  gobinary: 'Go',
  gomod: 'Go',
  gradle: 'Maven',
  hex: 'Hex',
  jar: 'Maven',
  npm: 'npm',
  nuget: 'NuGet',
  pip: 'PyPI',
  pipenv: 'PyPI',
  pnpm: 'npm',
  poetry: 'PyPI',
  pom: 'Maven',
  pub: 'Pub',
  'rust-binary': 'crates.io',
  uv: 'PyPI',
  yarn: 'npm',
};

// the GHSA ids of GitHub advisory links ('https://github.com/advisories/GHSA-…') among a Trivy vulnerability's URLs
const ADVISORY_LINK = /^https:\/\/github\.com\/advisories\/(GHSA(?:-[23456789cfghjmpqrvwx]{4}){3})\/?$/i;
const advisoryIds = (...urls) => urls.flat().map((u) => ADVISORY_LINK.exec(String(u || '').trim())?.[1]?.toUpperCase()).filter(Boolean);

// the highest CVSS v3 score any source of a Trivy vulnerability gives
const trivyScore = (cvss) => scoreOf(Math.max(0, ...Object.values(cvss || {}).map((s) => Number(s?.V3Score) || 0)));

/**
 * The findings of a `trivy fs --format json` report: a dependency finding per vulnerability (package, installed
 * version, CVE, fixed version, CVSS) and a code finding per failed misconfiguration (its check id as rule, its
 * file and first line). A missing report or one without results is no finding.
 * @param {any} report @param {string} [root] the scanned folder
 */
function parseTrivy(report, root = '') {
  const out = [];
  for (const result of listOf(report?.Results)) {
    const file = relativeTo(root, result.Target);
    for (const v of listOf(result.Vulnerabilities)) {
      const version = String(v.InstalledVersion || '');
      // "1.2.6, 2.0.1": the first fixed version above the installed one
      const fixedIn = String(v.FixedVersion || '').split(',').map((s) => s.trim()).filter((s) => s && (!version || compareVersions(s, version) > 0)).sort(compareVersions)[0] || null;
      const cvss = trivyScore(v.CVSS);
      out.push({
        ...base('trivy', 'dependency'),
        severity: severityOf(v.Severity, severityOfScore(cvss) || 'medium'),
        cvss,
        title: firstLine(v.Title || v.VulnerabilityID),
        package: String(v.PkgName || ''),
        version,
        ecosystem: TRIVY_ECOSYSTEMS[String(result.Type || '')] || String(result.Type || ''),
        // the advisory's own GHSA link in its references too, so it meets the GHSA-only findings (npm audit's); never
        // any other id a reference names (another vulnerability it cites would merge with this one)
        ids: [...new Set([String(v.VulnerabilityID || '').toUpperCase(), ...advisoryIds(v.PrimaryURL, listOf(v.References))].filter(Boolean))],
        file,
        fixedIn,
        major: isMajorUpgrade(version, fixedIn),
        urls: v.PrimaryURL && /^https:\/\//.test(v.PrimaryURL) ? [String(v.PrimaryURL)] : [],
      });
    }
    for (const m of listOf(result.Misconfigurations)) {
      if (m.Status && m.Status !== 'FAIL') continue;
      out.push({
        ...base('trivy', 'code'),
        severity: severityOf(m.Severity),
        title: firstLine(m.Title || m.Message || m.ID),
        rule: String(m.ID || m.AVDID || ''),
        file,
        line: Number(m.CauseMetadata?.StartLine) || 0,
        ...endOf(m.CauseMetadata?.StartLine, m.CauseMetadata?.EndLine),
        urls: m.PrimaryURL && /^https:\/\//.test(m.PrimaryURL) ? [String(m.PrimaryURL)] : [],
      });
    }
  }
  return out;
}

/**
 * The findings of a `zizmor --format json` report: a code finding per finding on the workflow file of its primary
 * location (zizmor's rows are 0-based, the finding's line 1-based), the audit as rule. #255: its path relative to
 * `root` (an absolute given_path, POSIX or Windows), a relative one without './'.
 * @param {any} findings @param {string} [root] the scanned folder
 */
function parseZizmor(findings, root = '') {
  return listOf(findings).filter((f) => f && !f.ignored).map((f) => {
    const locations = listOf(f.locations);
    const at = locations.find((l) => l?.symbolic?.kind === 'Primary') || locations[0] || {};
    const row = at.concrete?.location?.start_point?.row;
    return {
      ...base('zizmor', 'code'),
      severity: severityOf(f.determinations?.severity),
      title: firstLine(f.desc || f.ident),
      rule: String(f.ident || ''),
      // `zizmor .` names './.github/workflows/ci.yml': the path from the project's folder
      file: relativeTo(root, at.symbolic?.key?.Local?.given_path),
      line: Number.isFinite(Number(row)) && row !== null ? Number(row) + 1 : 0,
      urls: f.url && /^https:\/\//.test(f.url) ? [String(f.url)] : [],
    };
  });
}

/**
 * The findings of `actionlint -format '{{json .}}'`: a code finding per error, its check `kind` as rule, its message
 * as title. actionlint gives no severity: medium.
 * @param {any} errors
 */
function parseActionlint(errors) {
  return listOf(errors).map((e) => ({
    ...base('actionlint', 'code'),
    severity: 'medium',
    title: firstLine(e.message),
    rule: String(e.kind || ''),
    file: String(e.filepath || '').replace(/\\/g, '/'),
    line: Number(e.line) || 0,
  }));
}

// a URI's percent escapes decoded ('my%20proj' → 'my proj'); a malformed one as it is
const decoded = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

// a SARIF URI as a path: 'file:///C:/proj/a.js' → 'C:/proj/a.js', 'file:///home/p/a.js' → '/home/p/a.js';
// #255: percent escapes decoded, a relative URI ('src/a.js', './src/a.js') as it is
const sarifPath = (uri) => decoded(String(uri || '').replace(/^file:\/\//, '')).replace(/^\/([A-Za-z]:\/)/, '$1');

// a SARIF report's results (Electronegativity's `-o <file>.sarif`) as Electronegativity's own issues (the SARIF
// level is a severity word severityOf reads: error, warning, note)
const sarifIssues = (report) => listOf(report.runs).flatMap((run) => listOf(run?.results).map((r) => {
  const at = listOf(r.locations)[0]?.physicalLocation || {};
  return {
    id: r.ruleId,
    description: r.message?.text,
    // #255: SARIF 2.0 names it fileLocation
    file: sarifPath(at.artifactLocation?.uri || at.fileLocation?.uri),
    location: { line: at.region?.startLine, endLine: at.region?.endLine },
    severity: { name: r.properties?.severity || r.level },
  };
}));

/**
 * The findings of Electronegativity's output (its JSON list of issues, or a SARIF report): a code finding per
 * issue, its check id as rule.
 * @param {any} issues @param {string} [root] the scanned folder
 */
function parseElectronegativity(issues, root = '') {
  const list = issues && Array.isArray(issues.runs) ? sarifIssues(issues) : listOf(issues);
  return list.map((i) => ({
    ...base('electronegativity', 'code'),
    severity: severityOf(i.severity?.name),
    title: firstLine(i.description || i.id),
    rule: String(i.id || ''),
    file: relativeTo(root, i.file),
    line: Number(i.location?.line) || 0,
    ...endOf(i.location?.line, i.location?.endLine),
    urls: i.shortenedURL && /^https:\/\//.test(i.shortenedURL) ? [String(i.shortenedURL)] : [],
  }));
}

// ---- GitHub alerts ----------------------------------------------------------------------------

const TOOL_ALERTS = 'platform-alerts';
const openOnly = (list) => (Array.isArray(list) ? list : []).filter((a) => a && (!a.state || a.state === 'open'));

/** GitHub's Dependabot alerts (GET /repos/{owner}/{repo}/dependabot/alerts). */
function parseDependabot(alerts) {
  return openOnly(alerts).map((a) => {
    const adv = a.security_advisory || {};
    const name = String(a.dependency?.package?.name || a.security_vulnerability?.package?.name || '');
    const fixedIn = a.security_vulnerability?.first_patched_version?.identifier || null;
    return {
      ...base(TOOL_ALERTS, 'dependency'),
      severity: severityOf(adv.severity || a.security_vulnerability?.severity),
      cvss: scoreOf(adv.cvss?.score),
      title: String(adv.summary || ''),
      package: name,
      ids: idsIn(adv.ghsa_id, adv.cve_id, (adv.identifiers || []).map((i) => i?.value)),
      fixedIn: fixedIn ? String(fixedIn) : null,
      ecosystem: String(a.dependency?.package?.ecosystem || ''),
      file: String(a.dependency?.manifest_path || ''),
      urls: a.html_url ? [String(a.html_url)] : [],
    };
  });
}

/** GitHub's code scanning alerts (GET /repos/{owner}/{repo}/code-scanning/alerts). */
function parseCodeScanning(alerts) {
  return openOnly(alerts).map((a) => {
    const rule = a.rule || {};
    const at = a.most_recent_instance?.location || {};
    return {
      ...base(TOOL_ALERTS, 'code'),
      severity: rule.security_severity_level ? severityOf(rule.security_severity_level) : severityOf(rule.severity),
      title: String(rule.description || a.most_recent_instance?.message?.text || rule.id || '').split('\n')[0].slice(0, 200),
      rule: String(rule.id || ''),
      file: String(at.path || ''),
      line: Number(at.start_line) || 0,
      ...endOf(at.start_line, at.end_line),
      urls: a.html_url ? [String(a.html_url)] : [],
    };
  });
}

/**
 * GitHub's secret scanning alerts, each with its first location when read ({ ...alert, location: { path,
 * start_line, commit_sha } }). The alert's `secret` is never copied.
 */
function parseSecretScanning(alerts) {
  return openOnly(alerts).map((a) => ({
    ...base(TOOL_ALERTS, 'secret'),
    severity: 'high',
    title: String(a.secret_type_display_name || ''),
    rule: String(a.secret_type || ''),
    file: String(a.location?.path || ''),
    line: Number(a.location?.start_line) || 0,
    commit: String(a.location?.commit_sha || ''),
    ids: a.number ? [`ALERT-${Number(a.number)}`] : [],
    urls: a.html_url ? [String(a.html_url)] : [],
  }));
}

module.exports = {
  compareVersions,
  idsIn,
  isMajorUpgrade,
  majorOf,
  parseActionlint,
  parseCodeScanning,
  parseDependabot,
  parseElectronegativity,
  parseGitleaks,
  parseNpmAudit,
  parseOsv,
  parseSecretScanning,
  parseSemgrep,
  parseTrivy,
  parseZizmor,
  SEVERITIES,
  severityOf,
  severityOfScore,
};
