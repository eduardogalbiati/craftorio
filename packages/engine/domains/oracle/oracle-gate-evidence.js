// @ts-check
// The gate's progress evidence pack (#1103): built from the saved run and the run's checkout, without a model,
// before any advice turn. Items (ids E1..En, in this order): head (git HEAD of the run checkout), commits (since the
// previous review's SHA: the last review step's commit_sha or the last gate analysis's HEAD, else the run's start),
// tests (the latest suite result and the SHA it tested), ci (the newest CI run of the branch, when the service read
// it). Each item is fresh / stale / missing (classifyEvidence against HEAD); the pack is contradictory when fresh
// tests and fresh CI disagree, else missing when an item could not be read, else agrees. Unreadable evidence is
// said to be missing, never counted as zero progress; retry counters (commit_returns...) are left out because
// they reset after a success. The text is capped at PACK_MAX_BYTES.
'use strict';

const path = require('node:path');
const { readEvents } = require('../supervisor/supervisor');
const { git } = require('./oracle-read');
const {
  clipBytes,
  latestSuite,
  openGateIndex,
  runWorktree,
} = require('./oracle-run-saved');

const PACK_MAX_BYTES = 4096;
// the commit list's share of the pack, so the tests and CI lines after it are never clipped away
const COMMITS_MAX_BYTES = 2200;
const SUBJECT_MAX_BYTES = 120;
const SHA = /^[0-9a-f]{7,64}$/i;

/** @param {unknown} sha */
const isSha = (sha) => typeof sha === 'string' && SHA.test(sha);
/** @param {string} sha */
const short = (sha) => sha.slice(0, 7);
/** @param {string} a @param {string} b */
const sameSha = (a, b) => a.toLowerCase().startsWith(b.toLowerCase()) || b.toLowerCase().startsWith(a.toLowerCase());

/** fresh: tied to HEAD; stale: tied to an older SHA; missing: unreadable, or no SHA to compare. @param {{ sha?: unknown, headSha?: unknown, readable?: boolean }} input */
function classifyEvidence({ sha, headSha, readable }) {
  if (!readable || !isSha(sha) || !isSha(headSha)) return 'missing';
  return sameSha(String(sha), String(headSha)) ? 'fresh' : 'stale';
}

// the run checkout's git, which never looks above the checkout (a removed .git must not find an enclosing repository)
/** @param {string} dir @param {string} command @param {string[]} args */
const checkoutGit = (dir, command, args) => git(dir, command, args, { GIT_CEILING_DIRECTORIES: path.dirname(dir) });

/**
 * The SHA the previous review saw, from the events before the gate: the later of the last review step's
 * output.commit_sha and the last gate analysis's HEAD; null when neither was recorded.
 * @param {any[]} events
 */
function previousReview(events) {
  const at = events.findLast((e) => (e.type === 'step.finished' && /review/i.test(String(e.step_id || '')) && isSha(e.output?.commit_sha)) ||
    (e.type === 'oracle.gate_analysis' && isSha(e.evidence?.items?.find((i) => i?.kind === 'head')?.sha)));
  if (!at) return null;
  return at.type === 'step.finished'
    ? { sha: at.output.commit_sha, label: 'the previous review' }
    : { sha: at.evidence.items.find((i) => i.kind === 'head').sha, label: 'the previous gate analysis' };
}

/** @param {unknown} from @param {unknown} to */
function age(from, to) {
  const ms = Date.parse(String(to)) - Date.parse(String(from));
  if (!Number.isFinite(ms) || ms < 0) return '';
  const minutes = Math.round(ms / 60000);
  return minutes < 1 ? 'less than a minute before the gate' : minutes < 120 ? `${minutes} min before the gate` : `${Math.round(minutes / 60)} h before the gate`;
}

/** @param {unknown} status */
const passed = (status) => /^(?:pass|passed|success|succeeded|green)$/i.test(String(status || ''));
/** @param {unknown} status */
const failed = (status) => /^(?:fail|failed|failure|red|timed_out|cancelled|canceled)$/i.test(String(status || ''));

/** @param {string} label @param {string} state @param {string | null} sha @param {string | null} headSha */
function freshness(label, state, sha, headSha) {
  if (state === 'fresh') return `${label} at ${short(String(sha))} (HEAD)`;
  if (state === 'stale') return `${label} at ${short(String(sha))}: stale (older SHA, before the latest commit ${short(String(headSha))})`;
  return isSha(sha) ? `${label} at ${short(String(sha))}: freshness missing (HEAD could not be read)` : `${label}: freshness missing (not tied to a commit SHA)`;
}

/** The head item: git HEAD of the run checkout, or missing. @param {any} wt */
async function headItem(wt) {
  const headSha = wt?.dir ? await checkoutGit(wt.dir, 'rev-parse', ['--verify', 'HEAD']).then((s) => s.trim()).catch(() => '') : '';
  if (isSha(headSha)) return { kind: 'head', state: 'fresh', sha: headSha, text: `HEAD ${short(headSha)}${wt?.branch ? ` on ${wt.branch}` : ''}` };
  return { kind: 'head', state: 'missing', text: `HEAD: missing (${wt?.dir ? 'the run checkout is not a readable git repository' : 'no saved run checkout'})` };
}

/** The commits item: count and short subjects since `sinceSha`; missing (never zero) when git cannot say. @param {any} wt @param {string | null} head @param {unknown} sinceSha @param {string} since */
async function commitsItem(wt, head, sinceSha, since) {
  const commits = head && isSha(sinceSha)
    ? await checkoutGit(String(wt?.dir), 'log', ['--no-show-signature', '--no-notes', '--format=tformat:%h%x1f%s', `${sinceSha}..HEAD`, '--'])
      .then((out) => out.split('\n').filter(Boolean).map((line) => line.split('\x1f')))
      .catch(() => null)
    : null;
  if (!commits) {
    const why = !head ? 'git could not be read' : !isSha(sinceSha) ? `no SHA recorded for ${since}` : `${short(String(sinceSha))} is not in the run's history`;
    return { kind: 'commits', state: 'missing', text: `Commits since ${since}: missing (${why})` };
  }
  const n = commits.length;
  const first = `${n} new commit${n === 1 ? '' : 's'} since ${since} (${short(String(sinceSha))}..${short(String(head))})`;
  const list = commits.map(([sha, subject]) => `- ${sha} ${clipBytes(subject, SUBJECT_MAX_BYTES).replace(/\n/g, ' ')}`);
  return { kind: 'commits', state: 'fresh', count: n, sha: head, text: clipBytes([first, ...list].join('\n'), COMMITS_MAX_BYTES) };
}

/** A result item (tests or ci) tied to its SHA and age. @param {string} kind @param {string} label @param {unknown} sha @param {string | null} head @param {string} when */
function resultItem(kind, label, sha, head, when) {
  const tied = isSha(sha) ? String(sha) : null;
  const state = classifyEvidence({ sha: tied, headSha: head, readable: true });
  return { kind, state, ...(tied ? { sha: tied } : {}), text: `${freshness(label, state, tied, head)}${when ? `, ${when}` : ''}` };
}

/** The tests item: the latest suite result before the gate. @param {string} runDir @param {any[]} earlier @param {string | null} head @param {unknown} gateAt */
function testsItem(runDir, earlier, head, gateAt) {
  const output = latestSuite(runDir, earlier)?.output;
  if (!output) return { kind: 'tests', state: 'missing', text: 'Tests: missing (no suite result recorded before the gate)' };
  const status = String(output.status || 'unknown');
  const finished = earlier.findLast((e) => e.type === 'step.finished' && e.output === output);
  return { ...resultItem('tests', `Tests ${status}`, output.commit_sha, head, age(finished?.ts, gateAt)), status };
}

/** @param {any} run */
const ciTime = (run) => run.at || run.updatedAt || run.createdAt;

/** The ci item: the newest CI run, or missing; null when CI was not read. @param {any[] | null | undefined} ci @param {string | null} head @param {unknown} gateAt */
function ciItem(ci, head, gateAt) {
  if (ci === undefined) return null;
  const list = Array.isArray(ci) ? ci.filter((r) => r && typeof r === 'object') : null;
  if (!list) return { kind: 'ci', state: 'missing', text: 'CI: missing (the CI runs could not be read)' };
  const newest = list.slice().sort((a, b) => (Date.parse(ciTime(b) || '') || 0) - (Date.parse(ciTime(a) || '') || 0))[0];
  if (!newest) return { kind: 'ci', state: 'missing', text: 'CI: missing (no CI run found for the branch)' };
  const status = String(newest.conclusion || newest.status || 'unknown');
  return { ...resultItem('ci', `CI ${status}`, newest.sha, head, age(ciTime(newest), gateAt)), status };
}

/**
 * The CI runs of the run's branch for the pack, read by `readCi(branch)` (the service's platform read, each run
 * with the `sha` it tested): undefined when there is nothing to read (no checkout, a detached HEAD, a local-mode
 * run whose branch never reaches CI), null when the read fails (the pack says CI is missing).
 * @param {string} runDir @param {(branch: string) => Promise<any[] | null | undefined>} readCi @param {any[]} [events]
 */
async function branchCi(runDir, readCi, events = readEvents(runDir)) {
  const wt = runWorktree(runDir, events);
  if (!wt?.dir || wt.remote === false) return undefined;
  const branch = await checkoutGit(wt.dir, 'rev-parse', ['--abbrev-ref', 'HEAD']).then((s) => s.trim()).catch(() => '');
  if (!branch || branch === 'HEAD') return undefined;
  try { return await readCi(branch); } catch { return null; }
}

/** Fresh tests and fresh CI that disagree. @param {any} tests @param {any} run */
const disagree = (tests, run) => tests?.state === 'fresh' && run?.state === 'fresh' &&
  ((passed(tests.status) && failed(run.status)) || (failed(tests.status) && passed(run.status)));

/**
 * The pack: { state: agrees | missing | contradictory, items: [{ id, kind, state, sha?, count?, text }], text }.
 * `ci`: undefined (not read: no item), null (could not be read: missing) or [{ sha, status, conclusion, at }].
 * @param {{ runDir: string, approvalId?: string, sinceSha?: string | null, since?: string, ci?: any[] | null, events?: any[] }} input
 */
async function collectGateEvidence({ runDir, approvalId, sinceSha, since = 'the previous review', ci, events }) {
  const all = events || readEvents(runDir);
  const at = approvalId ? openGateIndex(all, approvalId) : -1;
  const earlier = at >= 0 ? all.slice(0, at) : all;
  const gateAt = at >= 0 ? all[at]?.ts : new Date().toISOString();
  const wt = runWorktree(runDir, earlier);
  const head = await headItem(wt);
  const headSha = head.sha || null;
  /** @type {any} */
  const tests = testsItem(runDir, earlier, headSha, gateAt);
  /** @type {any} */
  const run = ciItem(ci, headSha, gateAt);
  /** @type {any[]} */
  const items = [head, await commitsItem(wt, headSha, sinceSha, since), tests, ...(run ? [run] : [])];
  const contradictory = disagree(tests, run);
  if (contradictory) { tests.state = 'contradictory'; run.state = 'contradictory'; }
  items.forEach((item, n) => { item.id = `E${n + 1}`; });
  const state = contradictory ? 'contradictory' : items.some((i) => i.state === 'missing') ? 'missing' : 'agrees';
  const lines = items.map((i) => `[${i.id}] ${i.text}`);
  if (contradictory) lines.push(`Contradiction: ${tests.id} and ${run?.id} disagree at the same SHA.`);
  return { state, items: items.map(({ id, ...rest }) => ({ id, ...rest })), text: clipBytes(lines.join('\n'), PACK_MAX_BYTES) };
}

module.exports = {
  branchCi,
  classifyEvidence,
  collectGateEvidence,
  PACK_MAX_BYTES,
  previousReview,
};
