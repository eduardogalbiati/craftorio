// #596 GitLab's review line from an MR's merge status (gitlab.js pullReview): one rule for the MRs screen's list
// (parsePull) and the runs' summary (its PR "waiting for approval"). detailed_merge_status first, merge_status before
// GitLab 15.6.
const test = require('node:test');
const assert = require('node:assert/strict');
const gitlab = require('../platforms/gitlab');

test('#596 GitLab pullReview: not_approved asks for an approval, requested_changes asks for changes, the rest none', () => {
  const status = (m) => gitlab.pullReview(m).status;
  assert.deepEqual(
    [
      status({ detailed_merge_status: 'not_approved' }),
      status({ detailed_merge_status: 'requested_changes' }),
      status({ detailed_merge_status: 'mergeable' }),
      status({ detailed_merge_status: 'ci_still_running' }),
      status({ merge_status: 'can_be_merged' }),
      status({}),
    ],
    ['required', 'changes_requested', 'none', 'none', 'none', 'none'],
  );
  assert.deepEqual(gitlab.pullReview({ detailed_merge_status: 'not_approved' }).by, []);
});

test('#596 GitLab pullReview agrees with the MR list\'s review (parsePulls)', () => {
  for (const ms of ['not_approved', 'requested_changes', 'mergeable']) {
    const m = { iid: 1, web_url: 'https://gitlab.com/o/r/-/merge_requests/1', state: 'opened', detailed_merge_status: ms };
    assert.equal(gitlab.parsePulls([m])[0].review.status, gitlab.pullReview(m).status, ms);
  }
});
