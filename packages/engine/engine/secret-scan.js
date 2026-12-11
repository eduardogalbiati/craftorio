// @ts-check
// The secret scan of a run's commits (`type: secret_scan`, #49): gitleaks on a commit range, no agent, no
// model call. `scanSecrets` runs it and reads its JSON report; `commitRange` is what is scanned (base to
// HEAD, or from a tag); `newEntries` are the .gitleaksignore entries and the gitleaks configuration the
// range adds, for the code review; `findingsPrompt` and `reviewPrompt` are the prompts' lines (the filters
// `secret_findings` and `secret_review`). The step is run/secret-scan-step.js (`runSecretScanStep`).
// A finding keeps its rule, file, line and commit, never its value: gitleaks redacts its report
// (--redact), which is read from a temporary folder outside the worktree and the run folder, then deleted.
// Only a whole scan with an empty report is a pass: gitleaks exits with 1 for an error too, so findings
// have an exit code of their own, and every other ending is an error. #116: a range with no commit is not
// scanned at all (`commitCount`): the step says there is nothing to scan, never a pass.
// `resultOf` names which of the three a scan is (clean, found, not_checked) and, for not_checked, why
// (off, not_installed, no_checkout, no_commits, unreadable, failed, timed_out): the step's `result` and `not_checked`.

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execShim } = require('../domains/machine/shell');
const {
  installHint,
  installHintKey,
} = require('../domains/machine/install-commands');
const { redactBaseline } = require('./redact-baseline');
const { resolveCommandAsync } = require('./providers');
const { missingIds } = require('./simulation');
const { existingRefs } = require('./test-paths');
const { git, tryGit } = require('./worktree');

const FOUND_EXIT_CODE = 9;
const MAX_PROMPT_FINDINGS = 50;
const TIMEOUT_MS = 10 * 60e3;
const IGNORE_FILE = '.gitleaksignore';
const CONFIG_FILE = '.gitleaks.toml';
// the user's git settings (diff.noprefix, color.ui, an external diff) must not change what gitleaks reads
const LOG_FORMAT = ['--no-color', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/'];

const NOT_SCANNED = 'Secrets not scanned';

/** @typedef {{ rule: string, file: string, line: number, endLine?: number, commit: string }} Finding */

// The gitleaks of this machine, or null (also where the E2E hook makes it missing, simulation only)
async function findGitleaks() {
  if (missingIds().includes('gitleaks')) return null;
  const found = await resolveCommandAsync('gitleaks');
  return found ? found.file : null;
}

function notInstalledMessage() {
  const hint = installHint('gitleaks');
  return `${NOT_SCANNED}: gitleaks is not installed${hint ? ` (${hint})` : ''}.`;
}

/**
 * #110: the catalog key of notInstalledMessage(), the install hint as a parameter when there is one; a prose hint
 * names its own key in message_param_keys (installHintKey), which the screens translate before filling it in.
 */
function notInstalledKey() {
  const hint = installHint('gitleaks');
  if (!hint) return { message_key: 'engine.secret_scan_not_installed', message_params: {} };
  const hintKey = installHintKey('gitleaks');
  return { message_key: 'engine.secret_scan_not_installed_hint', message_params: { hint }, ...(hintKey ? { message_param_keys: { hint: hintKey } } : {}) };
}

/**
 * The commits to scan, as `{ head, not, from }`: `not` are the refs whose commits are not the run's, `from`
 * the commit the entries of the run are compared with ('' = the whole history). `since` (a tag, '' = the
 * whole history) wins over `refs`, of which the ones that exist are taken. Throws when the range cannot be
 * read.
 * @param {string} dir
 * @param {{ since?: string, refs?: string[] }} what
 */
async function commitRange(dir, { since, refs = [] }) {
  const head = await git(['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], dir).catch(() => { throw new Error('the checkout has no commit'); });
  const not = [];
  if (since !== undefined) {
    if (!since) return { head, not, from: '' };
    const tag = await tryGit(['rev-parse', '--verify', '--quiet', `${since}^{commit}`], dir);
    if (!tag) throw new Error(`${since} is not in the repository`);
    not.push(tag);
  } else {
    for (const ref of await existingRefs(dir, refs)) not.push(await git(['rev-parse', '--verify', `${ref}^{commit}`], dir));
    if (!not.length) throw new Error(`the base (${refs.join(', ') || 'none named'}) is not in the repository`);
  }
  const from = await tryGit(['merge-base', head, ...not], dir);
  return { head, not, from: from || not[0] };
}

/**
 * #116: how many commits `range` holds; zero means there is nothing to scan (never "No secret found").
 * @param {string} dir
 * @param {{ head: string, not: string[] }} range
 */
async function commitCount(dir, range) {
  return Number(await git(['rev-list', '--count', ...rangeArgs(range)], dir)) || 0;
}

// The commits of a range as git log / rev-list arguments: the count and the scan read the same ones
const rangeArgs = ({ head, not }) => [head, ...(not.length ? ['--not', ...not] : [])];

// A .gitleaksignore's entries with the comment lines above them, their reason
function entriesOf(text) {
  const out = [];
  let reason = [];
  for (const line of String(text || '').split(/\r?\n/).map((l) => l.trim())) {
    if (!line) reason = [];
    else if (line.startsWith('#')) reason.push(line.replace(/^#+\s*/, ''));
    else out.push({ entry: line, reason: redactBaseline(reason.join(' ')) });
  }
  return out;
}

/**
 * What the range changes in what gitleaks skips: `ignored`, the committed .gitleaksignore entries the base
 * does not have, each with its reason; `config`, the gitleaks configuration files it changes.
 * @param {string} dir
 * @param {{ head: string, from: string }} range
 */
async function newEntries(dir, { head, from }) {
  const show = async (commit) => (commit ? entriesOf(await tryGit(['show', `${commit}:${IGNORE_FILE}`], dir)) : []);
  const before = new Set((await show(from)).map((e) => e.entry));
  const ignored = (await show(head)).filter((e) => !before.has(e.entry));
  const changed = from ? await tryGit(['diff', '--name-only', from, head, '--', CONFIG_FILE], dir) : '';
  return { ignored, config: changed ? changed.split('\n') : [] };
}

// gitleaks reads both files from the worktree: one that is not committed would close a finding the
// commits still have
async function uncommitted(dir) {
  const status = await tryGit(['status', '--porcelain', '--ignored', '--', IGNORE_FILE, CONFIG_FILE], dir);
  return [IGNORE_FILE, CONFIG_FILE].filter((f) => String(status || '').split('\n').some((l) => l.trim().endsWith(f)));
}

// → { code, stderr, failed, timedOut }: `failed` says why gitleaks did not end by itself (a timeout, a stop);
// `timedOut` when it ran past TIMEOUT_MS (a stop of the run is not one)
function runGitleaks(file, args, { cwd, env, signal, timeout = TIMEOUT_MS }) {
  return new Promise((resolve) => {
    execShim(file, args, { cwd, env, signal, timeout, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (err, _stdout, stderr) => {
      const code = err ? err.code : 0;
      const failed = err && typeof code !== 'number' ? (err.killed ? `it was stopped after ${timeout >= 60e3 ? `${Math.round(timeout / 60e3)} minutes` : `${Math.round(timeout / 1e3)} seconds`}` : String(code || err.message)) : '';
      const timedOut = !!(err && err.killed && typeof code !== 'number' && !signal?.aborted);
      resolve({ code, stderr: String(stderr || ''), failed, timedOut });
    });
  });
}

// The last line gitleaks wrote about an error, short and redacted
function errorLine({ code, stderr, failed }) {
  if (failed) return redactBaseline(failed.split('\n')[0]).slice(0, 300);
  const lines = stderr.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const line = lines.filter((l) => /\b(FTL|ERR|Error)\b/.test(l)).pop() || lines.pop() || '';
  return redactBaseline(`exit code ${code}${line ? `: ${line}` : ''}`).slice(0, 300);
}

/** @returns {Finding[] | null} the report's findings, null when it is not a report */
function readReport(file) {
  let list;
  try { list = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
  if (!Array.isArray(list) || list.some((f) => !f || typeof f.RuleID !== 'string' || typeof f.File !== 'string')) return null;
  // #256: the end line too when the secret spans lines (a private key), for the Security tab's file view
  return list.map((f) => ({ rule: f.RuleID, file: f.File, line: Number(f.StartLine) || 0, ...(Number(f.EndLine) > Number(f.StartLine) ? { endLine: Number(f.EndLine) } : {}), commit: String(f.Commit || '') }));
}

const findingLine = (f) => `- ${f.rule} ${f.file}:${f.line} (commit ${f.commit.slice(0, 12)})`;

// The developer's prompt for a scan that found something (filter `secret_findings`); '' otherwise. How to
// treat each finding is the secret-triage skill's.
function findingsPrompt(output, base) {
  if (output?.status !== 'fail') return '';
  const lines = output.findings.slice(0, MAX_PROMPT_FINDINGS).map(findingLine);
  if (output.findings.length > lines.length) lines.push(`- and ${output.findings.length - lines.length} more`);
  return [
    "The orchestrator scanned the run's commits for secrets (gitleaks, #49) and found:",
    ...(lines.length ? lines : [output.message]),
    `Treat each one as the secret-triage skill says: rewrite the run's own commits, never one that is already on the base (\`${base}\`); never print, copy, test or use a value. Commit, and answer again in full.`,
  ].join('\n');
}

// The code review's lines about a scan (filter `secret_review`): what the change makes gitleaks skip, or that
// nothing was scanned; '' when there is nothing to judge.
function reviewPrompt(output) {
  if (!output) return '';
  const lines = [
    ...(output.ignored || []).map((e) => `- \`${e.entry}\`: ${e.reason || 'no reason given'}`),
    ...(output.config || []).map((file) => `- \`${file}\` changed: read its diff`),
  ];
  if (lines.length) lines.unshift('Secret scan (#49): the change makes gitleaks skip the following. Judge each one with the secret-triage skill (its Reviewer section):');
  if (output.status === 'skipped') lines.push(`${output.message} Look for secrets in the diff yourself.`);
  return lines.join('\n');
}

/**
 * Which of the three a scan output is: `clean` (a whole scan with an empty report), `found` (something to fix) or
 * `not_checked`, with why: the output's own `not_checked` when it has one, else `failed` for an error and
 * `not_installed` for a skip that says so.
 * @param {{ status?: string, not_checked?: string, message?: string } | null | undefined} output
 * @returns {{ result: 'clean' | 'found' | 'not_checked', not_checked?: string }}
 */
function resultOf(output) {
  if (output?.status === 'pass') return { result: 'clean' };
  if (output?.status === 'fail') return { result: 'found' };
  const why = output?.not_checked || (output?.status === 'error' ? 'failed' : /not installed/.test(String(output?.message || '')) ? 'not_installed' : 'unknown');
  return { result: 'not_checked', not_checked: why };
}

/**
 * gitleaks on the commits of `range` in `dir` (the checkout's top folder).
 * @param {{ dir: string, file: string, range: { head: string, not: string[] }, env?: object, signal?: AbortSignal, timeout?: number }} what
 * @returns {Promise<{ status: 'pass' | 'fail' | 'error', findings: Finding[], message: string, not_checked?: string, message_key?: string, message_params?: object }>}
 */
async function scanSecrets({ dir, file, range, env, signal, timeout }) {
  const open = await uncommitted(dir);
  if (open.length) return { status: 'fail', findings: [], message: `${open.join(' and ')} changed without a commit: commit it, with the reason of each entry, or undo it. The scan reads only what is committed.` };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'secret-scan-'));
  const report = path.join(tmp, 'report.json');
  try {
    const commits = rangeArgs(range);
    const ended = await runGitleaks(file, [
      'git',
      // without --log-opts gitleaks reads every branch
      `--log-opts=${[...LOG_FORMAT, ...commits].join(' ')}`,
      '--redact',
      // a `gitleaks:allow` comment has no reason and no entry the review sees
      '--ignore-gitleaks-allow',
      '--no-banner',
      '--no-color',
      '--report-format=json',
      `--report-path=${report}`,
      `--exit-code=${FOUND_EXIT_CODE}`,
      dir,
    ], { cwd: dir, env, signal, timeout });
    const findings = readReport(report);
    if (ended.code === 0 && findings && !findings.length) return { status: 'pass', findings: [], message: 'No secret found in the commits.' };
    if (ended.code === FOUND_EXIT_CODE && findings?.length) {
      return { status: 'fail', findings, message: `${findings.length} finding(s) in the commits:\n${findings.map(findingLine).join('\n')}` };
    }
    // #110: the screens' text by its catalog key; the English message feeds the prompts
    const error = errorLine(ended);
    if (ended.timedOut) return { status: 'error', findings: [], not_checked: 'timed_out', message: `${NOT_SCANNED}: gitleaks timed out (${error}).`, message_key: 'engine.secret_scan_timed_out', message_params: { error } };
    return { status: 'error', findings: [], not_checked: 'failed', message: `${NOT_SCANNED}: gitleaks failed (${error}).`, message_key: 'engine.secret_scan_failed', message_params: { error } };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * #159: gitleaks on the files of the checkout as they are now (`gitleaks dir`, not the history): `target` a file or
 * folder relative to `dir` ('' = the whole checkout). The Security workflow's final check reads it, as the old
 * commits keep a secret the fix removed (the history is the history gate's). A finding's `file` is relative to `dir`.
 * @param {{ dir: string, file: string, target?: string, env?: object, signal?: AbortSignal }} what
 * @returns {Promise<{ status: 'pass' | 'fail' | 'error', findings: Finding[], message: string, not_checked?: string }>}
 */
async function scanFolder({ dir, file, target = '', env, signal }) {
  if (target && !fs.existsSync(path.resolve(dir, target))) return { status: 'pass', findings: [], message: `${target} is gone: no secret in it.` };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'secret-scan-'));
  const report = path.join(tmp, 'report.json');
  try {
    const ended = await runGitleaks(file, [
      'dir', '--redact', '--ignore-gitleaks-allow', '--no-banner', '--no-color', '--report-format=json',
      `--report-path=${report}`, `--exit-code=${FOUND_EXIT_CODE}`, target || '.',
    ], { cwd: dir, env, signal });
    const found = readReport(report);
    const findings = (found || []).map((f) => ({ ...f, file: path.relative(dir, path.resolve(dir, f.file)).split(path.sep).join('/') }));
    if (ended.code === 0 && found && !found.length) return { status: 'pass', findings: [], message: 'No secret found in the files.' };
    if (ended.code === FOUND_EXIT_CODE && findings.length) return { status: 'fail', findings, message: `${findings.length} finding(s) in the files.` };
    return { status: 'error', findings: [], not_checked: ended.timedOut ? 'timed_out' : 'failed', message: `${NOT_SCANNED}: gitleaks ${ended.timedOut ? 'timed out' : 'failed'} (${errorLine(ended)}).` };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

module.exports = {
  commitCount,
  commitRange,
  findGitleaks,
  findingsPrompt,
  newEntries,
  NOT_SCANNED,
  notInstalledKey,
  notInstalledMessage,
  rangeArgs,
  resultOf,
  reviewPrompt,
  scanFolder,
  scanSecrets,
};
