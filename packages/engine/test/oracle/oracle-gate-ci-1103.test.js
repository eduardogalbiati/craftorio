// #1103: CI results tied to a commit SHA for the gate's evidence pack: the platform adapters give each run's SHA,
// branchCi reads the run's branch (packages/engine/domains/oracle/oracle-gate-evidence.js) and gateEvidence puts it
// in the pack (packages/engine/domains/oracle/oracle-gate-brief.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const { gateRun, git, APPROVAL_ID } = require('../fixtures/oracle-gate-714');
const { branchCi } = require('../../domains/oracle/oracle-gate-evidence');
const { gateEvidence } = require('../../domains/oracle/oracle-gate-brief');
const github = require('@craftorio/shared/platforms/github');
const gitlab = require('@craftorio/shared/platforms/gitlab');
const oraclePlatform = require('../../domains/oracle/oracle-platform');

test('#1103 the platform adapters tie each CI run to the SHA it tested', () => {
  const command = github.ciRunsCommand({ target: 'o/r', limit: 5, ref: 'feature/x' });
  assert.match(command.args[command.args.indexOf('--json') + 1], /headSha/);
  assert.equal(github.parseCiRuns(JSON.stringify([{ databaseId: 1, status: 'completed', conclusion: 'success', headSha: 'abc1234' }]))[0].sha, 'abc1234');
  assert.equal(gitlab.parseCiRuns(JSON.stringify([{ id: 2, status: 'failed', sha: 'def5678' }]))[0].sha, 'def5678');
  assert.equal(github.parseCiRuns(JSON.stringify([{ databaseId: 3 }]))[0].sha, null, 'no SHA given: null, never a guess');
});

test('#1103 the Oracle platform passes the branch filter to the adapter', () => {
  const command = oraclePlatform.ciRunsCommand('github', { target: 'o/r', ref: 'feature/x' });
  assert.equal(command.args[command.args.indexOf('--branch') + 1], 'feature/x');
});

test('#1103 branchCi reads the CI of the run checkout\'s branch; a failed read is missing (null)', async (t) => {
  const { runDir } = gateRun(t);
  const asked = [];
  const runs = await branchCi(runDir, async (branch) => { asked.push(branch); return [{ sha: 'a'.repeat(40), status: 'success' }]; });
  assert.deepEqual(asked, ['feature/router']);
  assert.equal(runs.length, 1);
  assert.equal(await branchCi(runDir, async () => { throw new Error('gh failed'); }), null);
});

test('#1103 branchCi reads nothing for a local-mode run or a run without a checkout', async (t) => {
  const { runDir, events, writeEvents } = gateRun(t);
  let called = 0;
  const readCi = async () => { called += 1; return []; };
  writeEvents(events.map((e) => (e.type === 'worktree.ready' ? { ...e, remote: false } : e)));
  assert.equal(await branchCi(runDir, readCi), undefined);
  writeEvents(events.filter((e) => e.type !== 'worktree.ready'));
  assert.equal(await branchCi(runDir, readCi), undefined);
  assert.equal(called, 0);
});

test('#1103 the gate brief puts the branch\'s CI at HEAD in the pack as fresh evidence', async (t) => {
  const { runDir, worktree } = gateRun(t);
  const head = git(worktree, 'rev-parse', 'HEAD');
  const { evidence } = await gateEvidence({ runDir, approvalId: APPROVAL_ID,
    readCi: async () => [{ sha: head, status: 'completed', conclusion: 'success', updatedAt: '2026-12-12T10:00:30Z' }] });
  const ci = evidence.items.find((i) => i.kind === 'ci');
  assert.equal(ci?.state, 'fresh');
  assert.equal(ci?.sha, head);
});

test('#1103 the gate brief says CI is missing when the branch\'s CI cannot be read', async (t) => {
  const { runDir } = gateRun(t);
  const { evidence } = await gateEvidence({ runDir, approvalId: APPROVAL_ID, readCi: async () => null });
  assert.equal(evidence.items.find((i) => i.kind === 'ci')?.state, 'missing');
});
