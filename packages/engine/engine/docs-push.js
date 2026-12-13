// @ts-check
// #290 the push of a separate documents repository after sdlc-record's merge (`type: push_docs`,
// run/machine-steps.js runPushDocsStep), when the project's setting "Commit and push automatically"
// (Project Settings › Documents, docs.push, docs-location.js) is on. The product repository only in Remote
// mode (#358, pushTarget): there the documents have no other way to the repository; in Local mode its main
// keeps its own rule (the owner pushes it).
// - safeContentFindings(repoDir, files) → [{ file, line, rule }]: the content check before anything is
//   published (`files` repository-relative with `/`, `line` 1-based): 'home-folder' (a /home/<user>/ or
//   /Users/<user>/ path), 'windows-user' (<drive>:\Users\<user>\) and 'token' (the token shapes of
//   redact-baseline.js BASELINE, the one list; its `env-pair` left out: documents name variables like
//   `NPM_TOKEN=<yours>` in prose; its `bearer` only with a digit in the value, not "Bearer authentication").
//   [] for clean files; a file of the working tree that cannot be read is skipped.
// - pushDocs(repoDir, { base, files, push }) → Promise<{ kind: 'push_docs', status, pushed, findings, reason,
//   message }>, never throws, never forces (`git push origin <base>`):
//   push false → 'waiting' (the commit waits for the owner's push); a content finding → 'blocked' (the
//   message names each file:line). The check covers `files` and every file changed by the commits of <base>
//   origin lacks, read from refs/heads/<base> (an unreadable file is a finding); a non-fast-forward →
//   'rejected', a refusal of the remote ([remote rejected], a hook) → 'rejected' with the remote's words; any
//   other error (no remote, no network, no credentials) → 'failed'; else 'pushed'. The commit always stays in
//   the local base.
//   #358 `update`: the local base first updated on origin/<base> (base-update.js updateBase, a rebase of its own
//   commits, never forced; a conflict → 'rejected', the base as it was).
// - pushTarget({ recorded, inputs, worktree, localMerge, simulated }) → { repo, base, files, remote? } | { skip }: the
//   repository a push_docs step pushes (#303: sdlc-test's stage record, the documents checkout's docs_branch;
//   #358 `remote`: sdlc-record's product repository in Remote mode, pushed with `update` whatever docs_push says).
// #652 commitFindings(repoDir, base, files, ref?), firstLine and refusal are shared with docs-publish.js (each act of
// the Documents screen published at once).
'use strict';

const fs = require('fs');
const path = require('path');
const { BASELINE } = require('./redact-baseline');
const { git } = require('./worktree');
const { updateBase } = require('./base-update'); // #358
const { classifyPushRefusal } = require('./push-refusal'); // #370

const PUSH_TIMEOUT_MS = 120e3;
const RULES = [
  { rule: 'home-folder', re: /(?:^|[^\w.-])\/(?:home|Users)\/[^/\s]+\//g },
  { rule: 'windows-user', re: /\b[A-Za-z]:[\\/]+Users[\\/]+[^\\/\s]+[\\/]/gi },
  ...BASELINE.filter((b) => b.name !== 'env-pair' && b.name !== 'bearer').map((b) => ({ rule: 'token', re: b.re })),
  // BASELINE's bearer with a digit in the value: prose ("Bearer authentication") is no token
  { rule: 'token', re: /\bBearer\s+(?=[^\s"'\\]*\d)[^\s"'\\]{8,}/gi },
];

// the findings of one file's text (an image, with a NUL byte, has no text to check)
function textFindings(file, text) {
  const findings = [];
  if (text.includes('\u0000')) return findings;
  text.split('\n').forEach((l, i) => {
    const rules = new Set(RULES.filter(({ re }) => new RegExp(re.source, re.flags.replace('g', '')).test(l)).map((r) => r.rule));
    for (const rule of rules) findings.push({ file: String(file), line: i + 1, rule });
  });
  return findings;
}

function safeContentFindings(repoDir, files) {
  const findings = [];
  for (const file of Array.isArray(files) ? files : []) {
    let text;
    try { text = fs.readFileSync(path.join(repoDir, ...String(file).split('/')), 'utf8'); } catch { continue; }
    findings.push(...textFindings(file, text));
  }
  return findings;
}

// The check of what the push publishes: `files` and every file the commits of <base> origin lacks changed
// (all of the base's files without an origin/<base>), read from refs/heads/<base> (the base may not be checked
// out in repoDir, mergeLocally moves it by update-ref). A deleted file publishes nothing; any other file that
// cannot be read is a finding ('unreadable'), never skipped. #652 `ref`: the commit to publish (docs-publish.js'
// acts replayed on origin/<base>), the local base by default.
/** @param {string} repoDir @param {string} base @param {string[]} files @param {string} [ref] */
async function commitFindings(repoDir, base, files, ref = `refs/heads/${base}`) {
  const ahead = await git(['-c', 'core.quotepath=off', 'diff', '--name-only', '--diff-filter=d', `refs/remotes/origin/${base}`, ref, '--'], repoDir)
    .catch(() => git(['ls-tree', '-r', '--name-only', ref], repoDir));
  const all = [...new Set([...(Array.isArray(files) ? files : []).map(String), ...ahead.split('\n').map((l) => l.trim()).filter(Boolean)])];
  const findings = [];
  for (const file of all) {
    let text;
    try { text = await git(['show', `${ref}:${file}`], repoDir); } catch (e) {
      if (/does not exist in|exists on disk, but not in/i.test(String(e.message))) continue;
      findings.push({ file, line: 0, rule: 'unreadable' });
      continue;
    }
    findings.push(...textFindings(file, text));
  }
  return findings;
}

const firstLine = (s) => String(s || '').split('\n').map((l) => l.trim()).find(Boolean) || '';

// why git refused the push (#370 push-refusal.js, the rule local-push.js uses too): a non-fast-forward (origin
// ahead) apart, the remote's own words (git's `! [remote rejected] … (reason)` line and the remote's `remote:`
// lines, e.g. a pre-receive hook or a protected branch); null when git never reached origin's answer
function refusal(said, base) {
  const why = classifyPushRefusal(said);
  if (why.moved) return `origin/${base} has commits the local ${base} lacks (non-fast-forward); never forced`;
  if (!why.refused) return null;
  return [why.line, ...why.remote].filter(Boolean).join('; ') || 'the remote rejected the push';
}

/** @param {string} repoDir @param {{ base?: string, files?: string[], push?: boolean, update?: boolean }} [opts] */
async function pushDocs(repoDir, { base = '', files = [], push = false, update = false } = {}) {
  const out = (status, message, extra = {}) => ({ kind: 'push_docs', status, pushed: status === 'pushed', findings: [], reason: status === 'pushed' ? '' : message, message, ...extra });
  try {
    if (!push) return out('waiting', `The documents commit is in the local ${base}, waiting for the owner's push (Project Settings › Documents › Commit and push automatically is off).`);
    // #358 Remote mode: the PR merged on origin, so the local base is behind it; its own commits (the documents)
    // go on top of origin/<base> first, never a force push. A conflict leaves the base as it was.
    if (update) {
      const updated = await updateBase({ repo: repoDir, base });
      if (updated.conflict) return out('rejected', `Not pushed: ${updated.error} Push it from the Roadmap once resolved.`, { reason: updated.error });
    }
    const findings = await commitFindings(repoDir, base, files);
    if (findings.length) {
      const where = findings.map((f) => (f.line ? `${f.file}:${f.line} (${f.rule})` : `${f.file} (${f.rule})`)).join(', ');
      return out('blocked', `Not pushed: the content check found what must not be published in ${where}. The commit stays in the local ${base}: fix it and push by hand.`, { findings });
    }
    try {
      await git(['push', 'origin', `refs/heads/${base}:refs/heads/${base}`], repoDir, { timeout: PUSH_TIMEOUT_MS, auth: true });
    } catch (e) {
      const said = String(e.message || e);
      const refused = refusal(said, base);
      const why = refused || firstLine(said.replace(/^git push failed:\s*/, '')) || 'git push failed';
      return out(refused ? 'rejected' : 'failed', `Not pushed: ${why}. The commit stays in the local ${base}.`, { reason: why });
    }
    return out('pushed', `Pushed the documents repository's ${base} to origin.`);
  } catch (e) {
    return out('failed', `Not pushed: ${firstLine(e.message)}. The commit stays in the local ${base}.`);
  }
}

// #303 what a push_docs step pushes: { repo, base, files } or { skip: why nothing is pushed }. sdlc-record merged
// its worktree into the documents repository's local base (worktree.repo / .base, after `merge: local`);
// sdlc-test's stage record (recordStage's output carries `status_set`) committed in the documents checkout
// itself, whose `docs_branch` is pushed with the record's files. The product (no docs_repo) only in Remote mode
// (#358: the Code & Build run opened a PR, `pr_url`): its local base, merged into by the record, holds the item's
// documents (the writer's and the record's commits) and nothing else reaches the repository; `remote: true`
// pushes it whatever docs_push says, after updating it on origin/<base>. In Local mode: skip, the owner pushes.
/** @param {{ recorded?: any, inputs?: any, worktree?: any, localMerge?: any, simulated?: boolean }} run */
function pushTarget({ recorded = {}, inputs = {}, worktree = null, localMerge = null, simulated = false }) {
  const docsRepo = String(inputs.docs_repo || '').trim();
  const files = recorded.files || [];
  if (!docsRepo && !String(inputs.pr_url || '').trim()) return { skip: 'Nothing pushed: the documents live in the product repository, whose local base the owner pushes (Local mode).' };
  if (Object.hasOwn(recorded, 'status_set')) {
    if (!docsRepo) return { skip: 'Nothing pushed: a Test stage record in the product repository stays in its local base.' };
    if (!files.length) return { skip: 'Nothing pushed: the run recorded nothing in the documents repository.' };
    return { repo: docsRepo, base: String(inputs.docs_branch || '').trim() || 'main', files };
  }
  if (!localMerge || !worktree?.repo) return { skip: `Nothing pushed: ${simulated ? 'a simulated run merges nothing locally' : 'the run did not merge into the documents repository\'s local base'}.` };
  return docsRepo ? { repo: worktree.repo, base: worktree.base, files } : { repo: worktree.repo, base: worktree.base, files, remote: true };
}

module.exports = {
  commitFindings,
  firstLine,
  pushDocs,
  pushTarget,
  refusal,
  safeContentFindings,
};
