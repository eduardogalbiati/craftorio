// #353: moving simulation into injected adapters keeps a simulated run's behaviour: a mock run of
// software-development emits the same events, with the fields simulation decides (see
// test/simulated-run-events-353.js), as before the change. The baseline
// test/fixtures/events-software-development-353.json was recorded on the base commit (dd2012a);
// two runs there gave the same 593 events. #465 adds the suite step's two step.log events (the
// focused round, then the whole suite): 595. #472 adds the run's first log event naming the
// repository commands it is about to run: 596. #696 adds the suite output's `new_baselines` ([]).
// #630 removed software-development.yaml (now feature.yaml in remote mode, tests first, the merge
// left to the team on the platform): re-recorded from feature.yaml (#723), two runs gave 443 events.
// #725: the E2E steps use new wizard test ids, so the testid_check step's message lists 151 (was 146).
// The build step's output gains `preexisting_vulnerabilities` (a vulnerability already on the base, never blocking).
// #724 #739 #743: the onboarding E2E steps use the wizard's new test ids: 156.
// #726: the "Why" label's test id wizard-workflow-why: 157.
// #731: the onboarding E2E steps check the project's City and Architecture tab test ids: 160.
// #723: that list follows this checkout's features and renderer, not simulation: the snapshot now
// keeps the test-id check's status and shape and replaces its `message` and `missing` list
// (test/simulated-run-events-353.js), so a new test id no longer turns this test red.
// #723: the baseline was recorded on Windows with Node v24.19.0; paths under a replaced folder now
// use '/' and this process's Node version reads <node-version>, so it holds on any machine.
// #809 replaced feature.yaml's pr_review gate with the pr_monitor step (pending, waiting, ready,
// merged): re-recorded (#723), two runs gave 447 events.
// #758: the warm_up step's schema has an optional `reuse` list, so its simulated answer carries one.
// #756: the developer loads developer-self-review and code-review pulls reuse-pass through `uses`:
// one more "skill loaded" log in develop and one in code_review: 449.
// #49: the secret scan (off in this run, engine-helpers.js) is a step before code_review, visited
// twice (5 events for 1 each time), and code-review pulls secret-triage through `uses` (one log in
// code_review; the developer loads it only on a turn a finding sends back): 458.
// #80: feature.yaml's ui_folders default is empty (no src/renderer/): the test-id check reads this
// whole checkout ('.'), finds every id and passes on its first visit, so the two returns to develop
// are gone: re-recorded, two runs gave 397 events.
// #110: the secret scan's output names its catalog key (message_key, message_params) beside the
// English message, so the run screens show it in the interface language.
// #123: bug-diagnosis is read on demand (developer-self-review's `reads`), no longer an inline skill
// of the developer: one "skill loaded" log less in develop: 396.
// #184: the ci step's schema has an optional `ci_note` (the not-tested-on-CI note), so its simulated answer carries one.
// #146: the suite output gains `flaky` ([] in simulation: a simulated run reruns nothing alone).
// #148: feature.yaml has a `route` input, so the run says at its start which path it takes (here the
// full path, complexity unknown): one log event right after workflow.started: 397.
// #166: the dependency check (skipped here: the simulated project has no package.json) is a step
// between secret_scan and code_review, visited twice (4 events each time): re-recorded, two runs
// gave 405 events.
// #147: the run says its context allowance at its start (a log of kind context_allowance right after
// the route's): 406.
// #203: code-review pulls security-review through `uses` (one more "skill loaded" log in code_review)
// and the reviewer's simulated answer carries `security_findings: []` (empty unless asked, so the mock
// never blocks on a security finding): 407.
// #218: the e2e step selects the changed screens' suites (`--changed "<base>"` before the --grep).
// #238: the developer's simulated answer carries its review tables (requirements, reuse) and
// siblings_checked; #237's no_screens_reason only when a sequence asks: re-recorded, 407 events.
// #279: the commit check (skipped: a simulated run) is a step between secret_scan and dependency_check,
// visited twice (4 events each time), and the test writer loads commit-message (one more "skill loaded"
// log in acceptance_tests): re-recorded, two runs gave 416 events.
// #425: clean_history (the merge agent's clean commits; the squash is skipped in simulation) runs between
// verify_change and ci, with a session of its own: re-recorded, two runs gave 433 events.
// #447: after the developer's CI fix the ci step goes back to the PR watcher's wait, not to an agent turn: the
// 21 events of that ci turn are gone (the rest unchanged): 412.
// #438: the developer loads gate-text (its summary goes into gates): one more "skill loaded" log
// before develop's session opens: 413.
// #432: code-review pulls human-writing through `uses`: one more "skill loaded" log before
// code_review's session opens: 414.
// #570: a suite is stopped only when it stopped moving, never for its total time: the suite output's
// `timeout_ms` is null and it gains `stalled`, `stall_ms` and `idle_ms` (three suite steps):
// re-recorded, two runs gave 412 events.
// #571: the whole suite became the default; the run keeps the former selection (module, changed) and
// the selected e2e round's message says "N of the M scenarios" (M masked: this checkout's features).
// The secret scan's output says which of three it is (`result`, `not_checked`) and whether the run `sends` the change:
// re-recorded, two runs gave the same events, the same number as before.
// #612: the ci step's schema has an optional `pr_text` (the parts the engine writes the PR's body from), so its three
// simulated answers carry one: re-recorded, 412 events.
// #601: a suite's output gains `step_command` (the command as given, before the engine's wrapping; three suite
// steps): re-recorded, 412 events, nothing else changed.
// #621: the PR is a draft until its pipeline passed: marked ready when the ci wait ends green (one log) and its draft
// state on the monitor's card (one more pr.monitor); the ci step's schema has an optional `drafts_unavailable`, so its
// three simulated answers carry one: re-recorded, two runs gave 414 events.
require('../../../domains/run').useRunComposition(); // #499: these tests start runs, so they hand the run its composition
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { simulatedSoftwareDevelopmentEvents } = require('../../simulated-run-events-353');

const BASELINE = path.join(__dirname, '..', '..', 'fixtures', 'events-software-development-353.json');

test('#353 a simulated run of software-development emits the same events as before the adapters', { timeout: 120000 }, async () => {
  const actual = await simulatedSoftwareDevelopmentEvents();
  const expected = JSON.parse(fs.readFileSync(BASELINE, 'utf8'));
  assert.equal(actual.status, 'success');
  assert.equal(actual.events.length, expected.events.length, 'number of events');
  // the first differing event, compared as text so a failure prints one short line per side
  const i = actual.events.findIndex((e, n) => JSON.stringify(e) !== JSON.stringify(expected.events[n]));
  assert.equal(i === -1 ? '' : `event ${i}: ${JSON.stringify(actual.events[i])}`, i === -1 ? '' : `event ${i}: ${JSON.stringify(expected.events[i])}`);
});
