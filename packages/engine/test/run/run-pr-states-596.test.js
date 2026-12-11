// #596 run-pr.js fetchRunPrState, the runs' summary's PR states, on the cases the acceptance tests leave out: a draft
// and a ready PR are open, a review asking for changes is not "waiting for approval", a merged PR keeps its merge
// commit, an unreadable URL is unknown; and prCache's `fetch` option reads through it.
const test = require('node:test');
const assert = require('node:assert/strict');
const runPr = require('../../domains/run/run-pr');

const pass = [{ name: 'ci', status: 'COMPLETED', conclusion: 'SUCCESS' }];
const gh = (json) => runPr.fetchRunPrState({ url: 'https://github.com/o/r/pull/7' }, { reader: async () => json });
const gl = (json) => runPr.fetchRunPrState({ url: 'https://gitlab.com/o/r/-/merge_requests/7' }, { reader: async () => json });

test('#596 GitHub: draft, ready and changes requested are open; merged keeps its commit', async () => {
  const states = await Promise.all([
    gh({ state: 'OPEN', isDraft: true, mergeable: 'MERGEABLE', statusCheckRollup: pass }),
    gh({ state: 'OPEN', isDraft: false, mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', statusCheckRollup: pass, reviewDecision: 'APPROVED' }),
    gh({ state: 'OPEN', isDraft: false, mergeable: 'MERGEABLE', mergeStateStatus: 'BLOCKED', statusCheckRollup: pass, reviewDecision: 'CHANGES_REQUESTED' }),
  ]);
  assert.deepEqual(states.map((s) => s.state), ['open', 'open', 'open']);
  const merged = await gh({ state: 'MERGED', mergeCommit: { oid: 'abc' } });
  assert.deepEqual([merged.state, merged.mergedCommit], ['merged', 'abc']);
});

test('#596 GitLab: a draft is open, an MR with no pipeline and merge_status not_approved (older GitLab) is waiting_approval', async () => {
  const draft = await gl({ state: 'opened', draft: true, detailed_merge_status: 'draft_status', head_pipeline: { status: 'success' } });
  const approval = await gl({ state: 'opened', draft: false, merge_status: 'not_approved', head_pipeline: null });
  assert.deepEqual([draft.state, approval.state], ['open', 'waiting_approval']);
});

test('#596 a URL that is no pull request is unknown, and prCache reads through its `fetch`', async () => {
  assert.equal((await runPr.fetchRunPrState({ url: 'https://example.com/x' })).state, 'unknown');
  let reads = 0;
  const cache = runPr.prCache({ reader: async () => { reads += 1; return { state: 'OPEN', mergeable: 'CONFLICTING', statusCheckRollup: pass }; }, fetch: runPr.fetchRunPrState });
  const pr = { number: 7, url: 'https://github.com/o/r/pull/7' };
  assert.equal((await cache.refresh(pr)).state, 'conflict');
  assert.equal((await cache.refresh(pr)).state, 'conflict');
  assert.equal(reads, 1);
});
