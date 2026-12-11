// #467: past the local merge's trailer (test/worktree-closes-trailer-467.test.js), the engine guarantees the rest:
//   - closing-trailer.js withClosingLines: the `Closes #<n>` lines join the footer, before Co-Authored-By;
//   - run/closing-issues.js runClosingIssues: the run's platform issues (never a local one) of the repository named
//     (origin, or the PR/MR's: never another repository's issue of the same number), none when it keeps its issue
//     open (vars.issue_stays_open);
//   - closing-trailer.js closingIssues: close/fix/resolve only ("Implements #n" closes nothing on GitHub), the rule
//     local-push.js and pr-closing.js read too;
//   - domains/local/local-push.js closeLeftOpen: after a push that landed, a run's issue a pushed commit closes and
//     still open is closed with a comment naming the commit, on GitHub (gh) and GitLab (glab); an issue no pushed
//     commit closes, or an origin that is a local folder, is never touched; a failure never throws;
//   - pr-closing.js: the PR/MR description gets the missing lines (before the Craftorio footer), saved only then;
//   - the run: the local merge gets the issues, push_main closes what stayed open, the PR step's description.
// The platform CLIs are faked (exec), git runs on throwaway repositories (test/worktree-helpers.js).
require('../../domains/run').useRunComposition(); // #179: the run's own machine steps come with its composition too
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { fixture, git } = require('../worktree-helpers');
const { closingIssues, withClosingLines } = require('../../engine/closing-trailer');
const { runClosingIssues } = require('../../engine/run/closing-issues');
const { closedIssues, closeLeftOpen } = require('../../domains/local/local-push');
const { ensurePrCloses, withPrClosingLines } = require('../../engine/pr-closing');
const { WorkflowRun } = require('../../engine/workflow');

const GH_ISSUE = (n, state) => JSON.stringify({ number: n, title: 't', state, labels: [], url: `https://github.com/o/r/issues/${n}`, author: { login: 'a' }, assignees: [], body: '' });
const GL_ISSUE = (n, state) => JSON.stringify({ iid: n, title: 't', state, labels: [], web_url: `https://gitlab.com/g/r/-/issues/${n}`, author: { username: 'a' }, assignees: [], description: '' });

// a fake platform CLI: answers `issue view` from `views` and records every call
function fakeCli(views = {}, { fail = null } = {}) {
  const calls = [];
  const exec = async (cli, args) => {
    calls.push([cli, ...args]);
    if (fail && args.includes(fail)) throw new Error(`${cli} ${args.slice(0, 2).join(' ')} failed: HTTP 403`);
    if (args[1] === 'view') return views[args[2]];
    return '';
  };
  return { calls, exec };
}

// a repository whose origin is `url` (only `git remote get-url origin` is read)
function repoWithOrigin(t, url) {
  const f = fixture(t);
  git(f.repo, 'remote', 'set-url', 'origin', url);
  return f;
}

const SHA = 'a'.repeat(40);

test('#467 withClosingLines: a subject alone gets a footer paragraph', () => {
  assert.equal(withClosingLines('fix(engine): x (#467)', [467]), 'fix(engine): x (#467)\n\nCloses #467\n');
});

test('#467 withClosingLines: the lines join the footer before Co-Authored-By, which stays last', () => {
  const msg = 'fix(engine): x (#467)\n\nWhy it changed.\n\nRefs #12\nCo-Authored-By: A <a@a>\n';
  assert.equal(withClosingLines(msg, [474, 467]), 'fix(engine): x (#467)\n\nWhy it changed.\n\nRefs #12\nCloses #467\nCloses #474\nCo-Authored-By: A <a@a>\n');
});

test('#467 runClosingIssues: the platform issues of the run and its inputs, never a local issue, once each', () => {
  const issues = [{ number: 12, url: 'https://github.com/o/r/issues/12' }, { number: 3, local: true }];
  const inputs = { issues: ['https://github.com/o/r/issues/12', 'https://github.com/o/r/issues/7'] };
  assert.deepEqual(runClosingIssues({ issues, inputs }, { repo: 'https://github.com/o/r.git' }), [7, 12]);
  assert.deepEqual(runClosingIssues({ inputs: { issue: 'fix the crash in #99' } }, { repo: 'https://github.com/o/r.git' }), []);
});

test('#467 runClosingIssues: only the issues of the repository named (origin, or the PR/MR\'s), never another repository\'s', () => {
  const issues = [{ number: 12, url: 'https://github.com/o/r/issues/12' }];
  const inputs = { issue: 'https://gitlab.com/g/r/-/issues/40', issues: 'https://github.com/other/repo/issues/7 https://github.com/O/R/issues/5' };
  assert.deepEqual(runClosingIssues({ issues, inputs }, { repo: 'https://github.com/o/r.git' }), [5, 12]);
  assert.deepEqual(runClosingIssues({ issues, inputs }, { repo: 'git@github.com:o/r.git' }), [5, 12]);
  assert.deepEqual(runClosingIssues({ issues, inputs }, { repo: 'https://github.com/o/r/pull/9' }), [5, 12]);
  assert.deepEqual(runClosingIssues({ issues, inputs }, { repo: 'git@gitlab.com:g/r.git' }), [40]);
  assert.deepEqual(runClosingIssues({ issues, inputs }, { repo: 'https://gitlab.com/g/r/-/merge_requests/3' }), [40]);
  assert.deepEqual(runClosingIssues({ issues, inputs }, { repo: 'https://github.com/fork/r.git' }), []);
  assert.deepEqual(runClosingIssues({ issues, inputs }, { repo: '/home/me/origin.git' }), [], 'a local-folder origin closes nothing');
  assert.deepEqual(runClosingIssues({ issues, inputs }), [], 'no repository: nothing');
});

test('#467 runClosingIssues: none when the run keeps its issue open (a variable, or the transition being taken)', () => {
  const inputs = { issue: 'https://github.com/o/r/issues/250' };
  const repo = 'https://github.com/o/r';
  assert.deepEqual(runClosingIssues({ inputs, vars: { issue_stays_open: 'yes' } }, { repo }), []);
  assert.deepEqual(runClosingIssues({ inputs, vars: {} }, { repo, staysOpen: 'yes' }), []);
  assert.deepEqual(runClosingIssues({ inputs, vars: {} }, { repo }), [250]);
});

test('#467 closingIssues: close, fix and resolve close an issue; "Implements #n" does not (GitHub has no such keyword)', () => {
  assert.deepEqual(closingIssues('feat: x\n\nCloses #3\nFixed #4\nResolves: #5, #6\nImplements #7\nimplemented #8'), [3, 4, 5, 6]);
  assert.deepEqual(closedIssues('feat: x\n\nImplements #7'), [], 'the commits local-push lists read the same rule');
});

test('#467 closeLeftOpen (GitHub): an issue still open after the push is commented with the commit, then closed', async (t) => {
  const f = repoWithOrigin(t, 'https://github.com/o/r.git');
  const dir = path.join(f.tmp, 'run', 'issues');
  const { calls, exec } = fakeCli({ 467: GH_ISSUE(467, 'OPEN') });
  const r = await closeLeftOpen({ repo: f.repo, base: 'main', issues: [467], commits: [{ sha: SHA, issues: [467] }], dir, exec });
  assert.deepEqual(r, { closed: [{ number: 467, commit: SHA }], already: [], failed: [] });
  const file = path.join(dir, 'close-issue-467.md');
  assert.deepEqual(calls, [
    ['gh', 'issue', 'view', '467', '--repo', 'o/r', '--json', calls[0][7]],
    ['gh', 'issue', 'comment', '467', '--repo', 'o/r', '--body-file', file],
    ['gh', 'issue', 'close', '467', '--repo', 'o/r', '--reason', calls[2][7]],
  ]);
  assert.equal(fs.readFileSync(file, 'utf8'), `Closed by ${SHA}, pushed to main.\n`);
});

test('#467 closeLeftOpen (GitLab): glab notes the commit on the issue and closes it', async (t) => {
  const f = repoWithOrigin(t, 'git@gitlab.com:g/r.git');
  const { calls, exec } = fakeCli({ 9: GL_ISSUE(9, 'opened') });
  const r = await closeLeftOpen({ repo: f.repo, base: 'main', issues: [9], commits: [{ sha: SHA, issues: [9] }], dir: path.join(f.tmp, 'issues'), exec });
  assert.deepEqual(r.closed, [{ number: 9, commit: SHA }]);
  assert.deepEqual(calls.map((c) => c.slice(0, 3)), [['glab', 'issue', 'view'], ['glab', 'issue', 'note'], ['glab', 'issue', 'close']]);
  assert.equal(calls[1][calls[1].indexOf('--message') + 1], `Closed by ${SHA}, pushed to main.\n`);
});

test('#467 closeLeftOpen: an issue the platform already closed is only read', async (t) => {
  const f = repoWithOrigin(t, 'https://github.com/o/r.git');
  const { calls, exec } = fakeCli({ 467: GH_ISSUE(467, 'CLOSED') });
  const r = await closeLeftOpen({ repo: f.repo, base: 'main', issues: [467], commits: [{ sha: SHA, issues: [467] }], dir: f.tmp, exec });
  assert.deepEqual(r, { closed: [], already: [467], failed: [] });
  assert.equal(calls.length, 1);
});

test('#467 closeLeftOpen: an issue no pushed commit closes, or another issue a commit closes, is never touched', async (t) => {
  const f = repoWithOrigin(t, 'https://github.com/o/r.git');
  const { calls, exec } = fakeCli({});
  const r = await closeLeftOpen({ repo: f.repo, base: 'main', issues: [467], commits: [{ sha: SHA, issues: [12] }], dir: f.tmp, exec });
  assert.deepEqual(r, { closed: [], already: [], failed: [] });
  assert.deepEqual(calls, []);
});

test('#467 closeLeftOpen: an origin that is a local folder closes nothing', async (t) => {
  const f = fixture(t);
  const { calls, exec } = fakeCli({});
  const r = await closeLeftOpen({ repo: f.repo, base: 'main', issues: [467], commits: [{ sha: SHA, issues: [467] }], dir: f.tmp, exec });
  assert.match(r.skipped, /not a GitHub or GitLab repository/);
  assert.deepEqual(calls, []);
});

test('#467 closeLeftOpen: a close the platform refuses is reported, never thrown', async (t) => {
  const f = repoWithOrigin(t, 'https://github.com/o/r.git');
  const { exec } = fakeCli({ 467: GH_ISSUE(467, 'OPEN') }, { fail: 'close' });
  const r = await closeLeftOpen({ repo: f.repo, base: 'main', issues: [467], commits: [{ sha: SHA, issues: [467] }], dir: f.tmp, exec });
  assert.deepEqual(r.closed, []);
  assert.deepEqual(r.failed.map((x) => x.number), [467]);
  assert.match(r.failed[0].error, /HTTP 403/);
});

test('#467 withPrClosingLines: the missing lines go before the Craftorio footer; a closed issue is left alone', () => {
  const body = 'Fixes the crash.\n\nFixes #12\n\n---\nMade with Craftorio\n';
  assert.deepEqual(withPrClosingLines(body, [12, 467]), { body: 'Fixes the crash.\n\nFixes #12\n\nCloses #467\n\n---\nMade with Craftorio\n', added: [467] });
  assert.deepEqual(withPrClosingLines('Fixes the crash.', [467]), { body: 'Fixes the crash.\n\nCloses #467\n', added: [467] });
  assert.deepEqual(withPrClosingLines('Closes #467', [467]).added, []);
});

test('#467 withPrClosingLines: an issue the description only "implements" still gets its Closes line', () => {
  assert.deepEqual(withPrClosingLines('Implements #467', [467]), { body: 'Implements #467\n\nCloses #467\n', added: [467] });
});

test('#467 ensurePrCloses (GitHub): reads the body, saves it from a file only when a line is missing', async (t) => {
  const f = fixture(t);
  const dir = path.join(f.tmp, 'pr');
  const calls = [];
  const exec = async (cli, args) => { calls.push([cli, ...args]); return args[1] === 'view' ? JSON.stringify({ body: 'Fixes the crash.' }) : ''; };
  const r = await ensurePrCloses({ url: 'https://github.com/o/r/pull/5', issues: [467], dir, exec });
  assert.deepEqual(r, { added: [467] });
  const file = path.join(dir, 'pr-5-body.md');
  assert.deepEqual(calls, [['gh', 'pr', 'view', '5', '--repo', 'github.com/o/r', '--json', 'body'], ['gh', 'api', '--method', 'PATCH', 'repos/o/r/pulls/5', '-F', `body=@${file}`]]); // #612 REST
  assert.equal(fs.readFileSync(file, 'utf8'), 'Fixes the crash.\n\nCloses #467\n');

  calls.length = 0;
  const again = async (cli, args) => { calls.push([cli, ...args]); return JSON.stringify({ body: 'Fixes the crash.\n\nCloses #467\n' }); };
  assert.deepEqual(await ensurePrCloses({ url: 'https://github.com/o/r/pull/5', issues: [467], dir, exec: again }), { added: [] });
  assert.equal(calls.length, 1, 'nothing saved when the description closes the issue already');
});

test('#467 ensurePrCloses (GitLab): #612 the description is saved through glab api from the file', async (t) => {
  const f = fixture(t);
  const calls = [];
  const exec = async (cli, args) => { calls.push([cli, ...args]); return args[1] === 'view' ? JSON.stringify({ description: 'Fixes it.' }) : ''; };
  assert.deepEqual(await ensurePrCloses({ url: 'https://gitlab.com/g/r/-/merge_requests/3', issues: [9], dir: f.tmp, exec }), { added: [9] });
  const file = path.join(f.tmp, 'pr-3-body.md');
  assert.deepEqual(calls[1], ['glab', 'api', 'projects/g%2Fr/merge_requests/3', '-X', 'PUT', '-F', `description=@${file}`]);
  assert.equal(fs.readFileSync(file, 'utf8'), 'Fixes it.\n\nCloses #9\n');
});

// ---- the run's wiring (a plain run state with a fake machine adapter, as test/run/push-base-step-861.test.js)

function runState({ vars = {}, issues = [{ number: 467, url: 'https://github.com/o/r/issues/467' }], machine = {} } = {}) {
  const events = [];
  const asked = {};
  const s = {
    mock: false,
    runDir: '/ws/runs/r1',
    issues,
    inputs: {},
    wf: { steps: [] },
    worktree: { repo: '/ws/repos/r', dir: '/ws/worktrees/r1', base: 'main' },
    ctx: { vars, local_merge: { branch: 'feat/x', base: 'main', commit: 'abc' } },
    machine: {
      simulated: false,
      git: async (args) => (args.join(' ') === 'remote get-url origin' ? 'https://github.com/o/r.git\n' : ''),
      mergeLocal: async (a) => { asked.merge = a; return { branch: 'feat/x', base: 'main', commit: 'abc', rebased: false }; },
      pushBase: async () => ({ pushed: true, how: 'push', target: 'https://github.com/o/r.git', commits: [{ sha: SHA, issues: [467] }], issues: [467] }),
      closeLeftOpen: async (a) => { asked.close = a; return { closed: [{ number: 467, commit: SHA }], already: [], failed: [] }; },
      ensurePrCloses: async (a) => { asked.pr = a; return { added: [467] }; },
      ...machine,
    },
    emitEvent: (type, data) => events.push({ type, ...data }),
  };
  return { s, events, asked };
}

test('#467 the local merge gets the run\'s issues; none when the transition sets issue_stays_open', async () => {
  const { s, asked } = runState();
  await WorkflowRun.prototype.mergeWorktreeLocally.call(s, {});
  assert.deepEqual(asked.merge.issues, [467]);
  await WorkflowRun.prototype.mergeWorktreeLocally.call(s, { staysOpen: 'yes' });
  assert.deepEqual(asked.merge.issues, []);
});

test('#467 the local merge and push_main leave out an issue of another repository than origin', async () => {
  const issues = [{ number: 467, url: 'https://github.com/o/r/issues/467' }, { number: 12, url: 'https://github.com/other/r/issues/12' }];
  const { s, asked } = runState({ issues });
  await WorkflowRun.prototype.mergeWorktreeLocally.call(s, {});
  assert.deepEqual(asked.merge.issues, [467]);
  await WorkflowRun.prototype.runPushBaseStep.call(s, { id: 'push_main', type: 'push_base' });
  assert.deepEqual(asked.close.issues, [467]);

  const elsewhere = runState({ machine: { git: async () => 'https://github.com/fork/r.git' } });
  await WorkflowRun.prototype.mergeWorktreeLocally.call(elsewhere.s, {});
  assert.deepEqual(elsewhere.asked.merge.issues, []);
  await WorkflowRun.prototype.runPushBaseStep.call(elsewhere.s, { id: 'push_main', type: 'push_base' });
  assert.equal(elsewhere.asked.close, undefined);
});

test('#467 push_main: after the push, the issue left open is closed and said in the chat', async () => {
  const { s, events, asked } = runState();
  const out = await WorkflowRun.prototype.runPushBaseStep.call(s, { id: 'push_main', type: 'push_base' });
  assert.deepEqual(asked.close, { repo: '/ws/repos/r', base: 'main', issues: [467], commits: [{ sha: SHA, issues: [467] }], platform: null, dir: path.join('/ws/runs/r1', 'issues') });
  assert.deepEqual(out.issues_closed, [467]);
  assert.ok(events.some((e) => e.type === 'log' && /#467 was still open after the push: closed/.test(e.message)));
});

test('#467 push_main: nothing is closed when the run keeps its issue open or the push did not land', async () => {
  const kept = runState({ vars: { issue_stays_open: 'yes' } });
  await WorkflowRun.prototype.runPushBaseStep.call(kept.s, { id: 'push_main', type: 'push_base' });
  assert.equal(kept.asked.close, undefined);
  const notPushed = runState({ machine: { pushBase: async () => ({ pushed: false, commits: [], issues: [] }) } });
  await WorkflowRun.prototype.runPushBaseStep.call(notPushed.s, { id: 'push_main', type: 'push_base' });
  assert.equal(notPushed.asked.close, undefined);
});

test('#467 the PR step: its description is checked for the run\'s issues; a failure is a warning, the output kept', async () => {
  const { s, events, asked } = runState();
  const output = { pr_url: 'https://github.com/o/r/pull/5', ci_status: 'pending' };
  assert.equal(await WorkflowRun.prototype.ensureRunPrCloses.call(s, { id: 'pr_open', wip_guard: true }, output), output);
  assert.deepEqual(asked.pr, { url: 'https://github.com/o/r/pull/5', issues: [467], dir: path.join('/ws/runs/r1', 'pr') });
  assert.ok(events.some((e) => /did not close #467: added "Closes #467"/.test(e.message || '')));

  const failing = runState({ machine: { ensurePrCloses: async () => { throw new Error('gh pr edit failed: HTTP 403'); } } });
  assert.equal(await WorkflowRun.prototype.ensureRunPrCloses.call(failing.s, { id: 'pr_open', wip_guard: true }, output), output);
  assert.ok(failing.events.some((e) => e.level === 'warn' && /HTTP 403/.test(e.message)));

  const other = runState();
  await WorkflowRun.prototype.ensureRunPrCloses.call(other.s, { id: 'review' }, output);
  assert.equal(other.asked.pr, undefined, 'only the step that opens the PR (wip_guard)');
  const kept = runState({ vars: { issue_stays_open: 'yes' } });
  await WorkflowRun.prototype.ensureRunPrCloses.call(kept.s, { id: 'pr_open', wip_guard: true }, output);
  assert.equal(kept.asked.pr, undefined, 'a run that keeps its issue open');
  const otherRepo = runState();
  await WorkflowRun.prototype.ensureRunPrCloses.call(otherRepo.s, { id: 'pr_open', wip_guard: true }, { pr_url: 'https://github.com/other/r/pull/5' });
  assert.equal(otherRepo.asked.pr, undefined, 'a PR on another repository than the issue\'s');
});
